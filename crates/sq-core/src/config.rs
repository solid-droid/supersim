//! Format-agnostic, layered configuration.
//!
//! A config *kind* is defined by its schema, never by its file format. Any of these load to the
//! same `serde_json::Value`:
//! `x.json`, `x.json5`, `x.jsonc`, `x.toml`, `x.yaml`/`x.yml`, `x.md` (YAML or TOML front matter),
//! plus `.local.*` override layers. Layers are deep-merged in order (later wins); arrays replace
//! unless the overlay object uses `{"$append": [...]}`.

use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde_json::{Map, Value};

use crate::error::{SqError, SqResult};

/// Supported config formats.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Json,
    Json5,
    Toml,
    Yaml,
    Markdown,
}

impl Format {
    pub fn from_path(path: &Path) -> Option<Self> {
        let ext = path.extension()?.to_str()?.to_ascii_lowercase();
        Some(match ext.as_str() {
            "json" => Format::Json,
            "json5" | "jsonc" => Format::Json5,
            "toml" => Format::Toml,
            "yaml" | "yml" => Format::Yaml,
            "md" | "markdown" => Format::Markdown,
            _ => return None,
        })
    }
}

/// Parse text in the given format into a JSON value.
pub fn parse_str(text: &str, format: Format) -> anyhow::Result<Value> {
    Ok(match format {
        Format::Json => serde_json::from_str(text)?,
        Format::Json5 => json5::from_str(text)?,
        Format::Toml => {
            let v: toml::Value = toml::from_str(text)?;
            serde_json::to_value(v)?
        }
        Format::Yaml => {
            if text.trim().is_empty() {
                Value::Object(Map::new())
            } else {
                serde_yaml_ng::from_str(text)?
            }
        }
        Format::Markdown => {
            let (front, body) = split_front_matter(text);
            let mut obj = match front {
                Some(FrontMatter::Yaml(y)) => parse_str(y, Format::Yaml)?,
                Some(FrontMatter::Toml(t)) => parse_str(t, Format::Toml)?,
                None => Value::Object(Map::new()),
            };
            if let Value::Object(m) = &mut obj {
                m.insert("$body".into(), Value::String(body.to_string()));
            }
            obj
        }
    })
}

pub enum FrontMatter<'a> {
    Yaml(&'a str),
    Toml(&'a str),
}

/// Split `---\nyaml\n---\nbody` or `+++\ntoml\n+++\nbody`.
pub fn split_front_matter(text: &str) -> (Option<FrontMatter<'_>>, &str) {
    let t = text.strip_prefix('\u{feff}').unwrap_or(text);
    for (fence, toml) in [("---", false), ("+++", true)] {
        if let Some(rest) = t.strip_prefix(fence) {
            if !(rest.starts_with('\n') || rest.starts_with("\r\n")) {
                continue;
            }
            let rest = rest.trim_start_matches(['\r', '\n']);
            // find closing fence at line start
            let mut idx = 0;
            for line in rest.split_inclusive('\n') {
                if line.trim_end() == fence {
                    let front = &rest[..idx];
                    let body = &rest[idx + line.len()..];
                    return (Some(if toml { FrontMatter::Toml(front) } else { FrontMatter::Yaml(front) }), body);
                }
                idx += line.len();
            }
        }
    }
    (None, t)
}

/// Load one file of any supported format.
pub fn load_file(path: &Path) -> SqResult<Value> {
    let format = Format::from_path(path).ok_or_else(|| SqError::Config {
        path: path.display().to_string(),
        message: "unsupported config format".into(),
    })?;
    let text = std::fs::read_to_string(path)?;
    parse_str(&text, format).map_err(|e| SqError::Config { path: path.display().to_string(), message: e.to_string() })
}

/// Load and deserialize a typed config.
pub fn load_typed<T: DeserializeOwned>(path: &Path) -> SqResult<T> {
    let v = load_file(path)?;
    serde_json::from_value(v).map_err(|e| SqError::Config { path: path.display().to_string(), message: e.to_string() })
}

/// Deep merge `overlay` into `base`. Objects merge recursively, scalars/arrays replace,
/// `{"$append": [..]}` appends to an existing array, `null` deletes the key.
pub fn merge(base: &mut Value, overlay: Value) {
    match (base, overlay) {
        (Value::Object(b), Value::Object(o)) => {
            for (k, v) in o {
                if v.is_null() {
                    b.remove(&k);
                    continue;
                }
                if let Value::Object(om) = &v {
                    if let Some(Value::Array(extra)) = om.get("$append") {
                        if let Some(Value::Array(existing)) = b.get_mut(&k) {
                            existing.extend(extra.iter().cloned());
                            continue;
                        }
                        b.insert(k, Value::Array(extra.clone()));
                        continue;
                    }
                }
                match b.get_mut(&k) {
                    Some(existing) => merge(existing, v),
                    None => {
                        b.insert(k, v);
                    }
                }
            }
        }
        (b, o) => *b = o,
    }
}

/// Load a file plus all its layers: `name.ext` then any `name.local.*` sibling, then explicit extras.
pub fn load_layered(path: &Path, extra_layers: &[PathBuf]) -> SqResult<Value> {
    let mut value = load_file(path)?;
    for layer in local_layers(path) {
        merge(&mut value, load_file(&layer)?);
    }
    for layer in extra_layers {
        if layer.exists() {
            merge(&mut value, load_file(layer)?);
        }
    }
    Ok(value)
}

/// `scene.json5` -> any of `scene.local.json5`, `scene.local.toml`, … that exist.
pub fn local_layers(path: &Path) -> Vec<PathBuf> {
    let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else { return vec![] };
    let Some(dir) = path.parent() else { return vec![] };
    let mut out = vec![];
    for ext in ["json", "json5", "jsonc", "toml", "yaml", "yml"] {
        let p = dir.join(format!("{stem}.local.{ext}"));
        if p.exists() {
            out.push(p);
        }
    }
    out
}

/// Find a config by base name in a directory regardless of format, e.g. `find_any(dir, "superqvrn")`.
pub fn find_any(dir: &Path, base: &str) -> Option<PathBuf> {
    for ext in ["toml", "json5", "json", "jsonc", "yaml", "yml"] {
        let p = dir.join(format!("{base}.{ext}"));
        if p.exists() {
            return Some(p);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_every_format_to_the_same_value() {
        let expected = json!({"name": "wing", "speed": 25, "tags": ["a", "b"]});
        assert_eq!(parse_str(r#"{"name":"wing","speed":25,"tags":["a","b"]}"#, Format::Json).unwrap(), expected);
        assert_eq!(parse_str("{name:'wing', speed:25, tags:['a','b'], // c\n}", Format::Json5).unwrap(), expected);
        assert_eq!(parse_str("name='wing'\nspeed=25\ntags=['a','b']", Format::Toml).unwrap(), expected);
        assert_eq!(parse_str("name: wing\nspeed: 25\ntags: [a, b]", Format::Yaml).unwrap(), expected);
    }

    #[test]
    fn markdown_front_matter() {
        let v = parse_str("---\ntitle: Hi\ntags: [x]\n---\n# Body\ntext", Format::Markdown).unwrap();
        assert_eq!(v["title"], "Hi");
        assert_eq!(v["$body"], "# Body\ntext");
        let t = parse_str("+++\ntitle = 'T'\n+++\nbody", Format::Markdown).unwrap();
        assert_eq!(t["title"], "T");
        let none = parse_str("just text", Format::Markdown).unwrap();
        assert_eq!(none["$body"], "just text");
    }

    #[test]
    fn deep_merge_rules() {
        let mut base = json!({"a": {"x": 1, "y": 2}, "list": [1], "keep": true, "drop": 1});
        merge(&mut base, json!({"a": {"y": 3}, "list": {"$append": [2, 3]}, "drop": null, "new": "n"}));
        assert_eq!(base, json!({"a": {"x": 1, "y": 3}, "list": [1, 2, 3], "keep": true, "new": "n"}));
    }

    #[test]
    fn layered_files_merge() {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join("scene.json5");
        std::fs::write(&main, "{ renderer: 'three', physics: { hz: 60 } }").unwrap();
        std::fs::write(dir.path().join("scene.local.toml"), "renderer = 'babylon'").unwrap();
        let v = load_layered(&main, &[]).unwrap();
        assert_eq!(v, json!({"renderer": "babylon", "physics": {"hz": 60}}));
    }
}
