//! `sim-hub` — assemble and run the SuperSim hub (embedded or standalone).

use std::path::{Path, PathBuf};

pub mod players;
pub mod module;

pub use players::{AuditEntry, Claims, Players, SESSION_MS, verify_with};
pub use module::SimModule;

/// Open a hub on `root` with the SuperSim module registered.
pub fn open_hub(root: PathBuf) -> anyhow::Result<sim_server::Hub> {
    let hub = sim_server::Hub::open(root)?;
    hub.add_module(&SimModule);
    Ok(hub)
}

/// Default workspace for desktop apps: `$SIM_WORKSPACE`, `$SQ_WORKSPACE`, else `~/SuperSim`.
pub fn default_workspace() -> PathBuf {
    if let Ok(p) = std::env::var("SIM_WORKSPACE").or_else(|_| std::env::var("SQ_WORKSPACE")) {
        return PathBuf::from(p);
    }
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join("SuperSim")
}

/// Embedded mode: if a hub already answers on `port`, reuse it;
/// otherwise initialise the workspace if needed and start one in-process.
/// Returns the hub URL.
pub async fn ensure_hub(root: PathBuf, port: u16) -> anyhow::Result<String> {
    let url = format!("http://127.0.0.1:{port}");
    if tokio::net::TcpStream::connect(("127.0.0.1", port)).await.is_ok() {
        return Ok(url);
    }
    if sim_core::config::find_any(&root, "supersim").is_none() && sim_core::config::find_any(&root, "superqvrn").is_none() {
        init_workspace(&root)?;
    }
    let hub = open_hub(root.clone())?;
    let watch = sim_core::watch::watch(&root, hub.events.clone(), std::time::Duration::from_millis(250)).ok();
    sim_server::spawn(hub, format!("127.0.0.1:{port}").parse()?).await?;
    // keep the watcher alive for the process lifetime
    std::mem::forget(watch);
    Ok(url)
}

pub fn init_workspace(root: &Path) -> anyhow::Result<usize> {
    let mut n = 0;
    let mut write = |rel: &str, content: &str| -> anyhow::Result<()> {
        let p = root.join(rel);
        if let Some(d) = p.parent() {
            std::fs::create_dir_all(d)?;
        }
        if !p.exists() {
            std::fs::write(p, content.trim_start())?;
            n += 1;
        }
        Ok(())
    };
    write("supersim.toml", WORKSPACE_TOML)?;
    write(".gitignore", ".sim/\n")?;
    Ok(n)
}

pub const WORKSPACE_TOML: &str = r#"
# SuperSim workspace. Edit any file in any editor.
name = "supersim-workspace"
theme = "neon"

[server]
mode = "embedded"      # embedded | server | always-on | client
host = "127.0.0.1"
port = 7700

[ai]
# Free, local, OpenAI-compatible endpoints (llama.cpp `llama-server`, Ollama, LM Studio…).
# With none running, the built-in offline model keeps every feature working.
monthly_cap_usd = 0
offline_fallback = true
[[ai.endpoints]]
name = "llama-server"
base_url = "http://127.0.0.1:8080/v1"
[[ai.endpoints]]
name = "ollama"
base_url = "http://127.0.0.1:11434/v1"
[ai.models]
small = "qwen3.5:0.8b"
big = "qwen3.5:9b"
"#;
