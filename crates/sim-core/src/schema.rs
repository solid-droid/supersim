//! Registry of config kinds → JSON Schema. Rust structs are the single source of truth
//! (`schemars`); schemas are exported to `.sq/schemas/` so any editor gets autocomplete,
//! and are used to validate files on load/hot-reload.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use parking_lot::RwLock;
use schemars::JsonSchema;
use serde_json::Value;

use crate::error::{SqError, SqResult};

#[derive(Clone, Default)]
pub struct SchemaRegistry {
    kinds: Arc<RwLock<BTreeMap<String, Value>>>,
}

impl SchemaRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register<T: JsonSchema>(&self, kind: &str) {
        let schema = schemars::schema_for!(T);
        self.register_value(kind, serde_json::to_value(schema).expect("schema serializes"));
    }

    pub fn register_value(&self, kind: &str, schema: Value) {
        self.kinds.write().insert(kind.to_string(), schema);
    }

    pub fn get(&self, kind: &str) -> Option<Value> {
        self.kinds.read().get(kind).cloned()
    }

    pub fn kinds(&self) -> Vec<String> {
        self.kinds.read().keys().cloned().collect()
    }

    /// Validate a value against a kind. Unknown kinds pass (open world).
    pub fn validate(&self, kind: &str, value: &Value) -> SqResult<()> {
        let Some(schema) = self.get(kind) else { return Ok(()) };
        let validator = jsonschema::validator_for(&schema)
            .map_err(|e| SqError::Validation { kind: kind.into(), errors: vec![e.to_string()] })?;
        let errors: Vec<String> =
            validator.iter_errors(value).map(|e| format!("{} (at {})", e, e.instance_path())).collect();
        if errors.is_empty() { Ok(()) } else { Err(SqError::Validation { kind: kind.into(), errors }) }
    }

    /// Write every schema to `<dir>/<kind>.schema.json`.
    pub fn export(&self, dir: &Path) -> SqResult<usize> {
        std::fs::create_dir_all(dir)?;
        let kinds = self.kinds.read();
        for (kind, schema) in kinds.iter() {
            std::fs::write(dir.join(format!("{kind}.schema.json")), serde_json::to_string_pretty(schema)?)?;
        }
        Ok(kinds.len())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;
    use serde_json::json;

    #[derive(Deserialize, JsonSchema)]
    #[allow(dead_code)]
    struct Thing {
        name: String,
        #[serde(default)]
        count: u32,
    }

    #[test]
    fn register_validate_export() {
        let r = SchemaRegistry::new();
        r.register::<Thing>("thing");
        assert!(r.validate("thing", &json!({"name": "a", "count": 2})).is_ok());
        assert!(r.validate("thing", &json!({"count": "x"})).is_err());
        assert!(r.validate("unknown", &json!(1)).is_ok());
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(r.export(dir.path()).unwrap(), 1);
        assert!(dir.path().join("thing.schema.json").exists());
    }
}
