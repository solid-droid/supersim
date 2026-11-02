//! Workspace = a folder of files. `supersim.(toml|json5|json|yaml)` at the root marks it.

use std::path::{Path, PathBuf};

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

use crate::config;
use crate::error::SqResult;

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, Default)]
#[serde(default)]
pub struct WorkspaceConfig {
    pub name: String,
    pub server: ServerConfig,
    pub ai: AiConfig,
    pub theme: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(default)]
pub struct ServerConfig {
    /// embedded | server | always-on | client
    pub mode: String,
    pub host: String,
    pub port: u16,
    /// Hub URL when `mode = "client"`.
    pub hub: Option<String>,
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self { mode: "embedded".into(), host: "127.0.0.1".into(), port: 7700, hub: None }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(default)]
pub struct AiConfig {
    /// OpenAI-compatible endpoints (llama-server, Ollama, LM Studio, vLLM …). Local and free by default.
    pub endpoints: Vec<AiEndpoint>,
    /// Logical tier → model id, e.g. small = "qwen3.5-0.8b", big = "qwen3.5-9b".
    pub models: std::collections::BTreeMap<String, String>,
    /// Hard monthly cap for paid providers. Zero budget by default.
    pub monthly_cap_usd: f64,
    /// Use the built-in offline heuristic model when no endpoint answers.
    pub offline_fallback: bool,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            endpoints: vec![
                AiEndpoint { name: "llama-server".into(), base_url: "http://127.0.0.1:8080/v1".into(), api_key: None, paid: false },
                AiEndpoint { name: "ollama".into(), base_url: "http://127.0.0.1:11434/v1".into(), api_key: None, paid: false },
            ],
            models: Default::default(),
            monthly_cap_usd: 0.0,
            offline_fallback: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct AiEndpoint {
    pub name: String,
    pub base_url: String,
    #[serde(default)]
    pub api_key: Option<String>,
    /// Paid endpoints are skipped while `monthly_cap_usd == 0`.
    #[serde(default)]
    pub paid: bool,
}

#[derive(Debug, Clone)]
pub struct Workspace {
    pub root: PathBuf,
    pub config: WorkspaceConfig,
}

impl Workspace {
    /// Open a workspace at `root` (config file optional – defaults apply).
    pub fn open(root: impl Into<PathBuf>) -> SqResult<Self> {
        let root = root.into();
        std::fs::create_dir_all(&root)?;
        let config = match config::find_any(&root, "supersim").or_else(|| config::find_any(&root, "superqvrn")) {
            Some(p) => {
                let v = config::load_layered(&p, &[])?;
                serde_json::from_value(v).map_err(|e| crate::SqError::Config {
                    path: p.display().to_string(),
                    message: e.to_string(),
                })?
            }
            None => WorkspaceConfig::default(),
        };
        Ok(Self { root, config })
    }

    /// Walk up from `start` to find a folder containing `supersim.*`.
    pub fn discover(start: &Path) -> Option<PathBuf> {
        let mut cur = Some(start);
        while let Some(dir) = cur {
            if config::find_any(dir, "supersim").is_some() || config::find_any(dir, "superqvrn").is_some() {
                return Some(dir.to_path_buf());
            }
            cur = dir.parent();
        }
        None
    }

    pub fn path(&self, rel: impl AsRef<Path>) -> PathBuf {
        self.root.join(rel)
    }

    /// `.sq/` state folder (index, caches, run logs). Derived data only – safe to delete.
    pub fn state_dir(&self) -> PathBuf {
        let p = self.root.join(".sim");
        let _ = std::fs::create_dir_all(&p);
        p
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_with_and_without_config() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::open(dir.path()).unwrap();
        assert_eq!(ws.config.server.port, 7700);
        assert_eq!(ws.config.ai.monthly_cap_usd, 0.0);

        std::fs::write(dir.path().join("supersim.yaml"), "name: demo\nserver:\n  port: 9000\n").unwrap();
        let ws = Workspace::open(dir.path()).unwrap();
        assert_eq!(ws.config.name, "demo");
        assert_eq!(ws.config.server.port, 9000);
        let nested = dir.path().join("a/b");
        std::fs::create_dir_all(&nested).unwrap();
        assert_eq!(Workspace::discover(&nested).unwrap(), dir.path());
    }
}
