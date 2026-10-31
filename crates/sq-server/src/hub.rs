use std::path::PathBuf;
use std::sync::Arc;

use serde_json::{json, Value};
use sq_ai::Ai;
use sq_core::{schema::SchemaRegistry, CommandBus, CommandSpec, EventBus, SqError, Workspace};
use sq_store::Store;

/// A pluggable module (SuperSim, plugins…).
pub trait Module: Send + Sync {
    fn name(&self) -> &str;
    /// Register commands and schemas. Called once at startup.
    fn register(&self, hub: &Hub);
}

/// Everything shared by all modules. Cheap to clone.
#[derive(Clone)]
pub struct Hub {
    pub workspace: Arc<Workspace>,
    pub bus: CommandBus,
    pub events: EventBus,
    pub store: Store,
    pub ai: Ai,
    pub fetcher: sq_scrape::Fetcher,
    pub schemas: SchemaRegistry,
    /// Browser apps that provide commands over `/api/apps/connect`.
    pub apps: crate::apps::AppRegistry,
    modules: Arc<parking_lot::Mutex<Vec<String>>>,
    /// Directories with built app UIs to serve at `/apps/{name}`.
    pub app_dirs: Arc<Vec<(String, PathBuf)>>,
}

impl Hub {
    /// Open a hub on a workspace folder. Creates `.sq/hub.db`.
    pub fn open(root: impl Into<PathBuf>) -> anyhow::Result<Self> {
        let ws = Workspace::open(root)?;
        let store = Store::open(&ws.state_dir().join("hub.db"))?;
        Self::with_store(ws, store)
    }

    /// In-memory hub (tests, ephemeral sessions).
    pub fn ephemeral(root: impl Into<PathBuf>) -> anyhow::Result<Self> {
        let ws = Workspace::open(root)?;
        Self::with_store(ws, Store::memory()?)
    }

    fn with_store(ws: Workspace, store: Store) -> anyhow::Result<Self> {
        let events = EventBus::default();
        let bus = CommandBus::new(events.clone());
        let ai = Ai::from_config(&ws.config.ai);
        let fetcher = sq_scrape::Fetcher::new(Default::default());
        let apps = crate::apps::AppRegistry::new(bus.clone(), events.clone());
        let hub = Self {
            workspace: Arc::new(ws),
            bus,
            events,
            store,
            ai,
            fetcher,
            schemas: SchemaRegistry::new(),
            apps,
            modules: Default::default(),
            app_dirs: Arc::new(vec![]),
        };
        hub.register_core();
        Ok(hub)
    }

    pub fn with_app_dirs(mut self, dirs: Vec<(String, PathBuf)>) -> Self {
        self.app_dirs = Arc::new(dirs);
        self
    }

    pub fn add_module(&self, m: &dyn Module) {
        m.register(self);
        self.modules.lock().push(m.name().to_string());
    }

    pub fn modules(&self) -> Vec<String> {
        self.modules.lock().clone()
    }

    fn register_core(&self) {
        self.schemas.register::<sq_core::WorkspaceConfig>("workspace");
        self.schemas.register::<sq_scrape::CrawlSpec>("crawl");
        self.modules.lock().push("core".into());
        crate::fs::register(&self.bus, &self.workspace.root);
        crate::sys::register(&self.bus);
        crate::apps::register(&self.bus, self.apps.clone());

        let bus = self.bus.clone();
        self.bus.register_fn(CommandSpec::new("sq.commands", "List all commands").deterministic(), move |_c, _a| {
            let bus = bus.clone();
            async move { Ok(serde_json::to_value(bus.specs())?) }
        });
        let ws = self.workspace.clone();
        self.bus.register_fn(CommandSpec::new("sq.workspace", "Workspace info"), move |_c, _a| {
            let ws = ws.clone();
            async move { Ok(json!({"root": ws.root.display().to_string(), "config": ws.config})) }
        });
        let schemas = self.schemas.clone();
        let ws = self.workspace.clone();
        self.bus.register_fn(
            CommandSpec::new("sq.schema.export", "Export JSON Schemas").describe("Write every config kind's JSON Schema to .sq/schemas for editor autocomplete.").mutating(),
            move |_c, _a| {
                let (schemas, ws) = (schemas.clone(), ws.clone());
                async move {
                    let dir = ws.state_dir().join("schemas");
                    let n = schemas.export(&dir)?;
                    Ok(json!({"exported": n, "dir": dir.display().to_string(), "kinds": schemas.kinds()}))
                }
            },
        );
        let store = self.store.clone();
        self.bus.register_fn(
            CommandSpec::new("sq.search", "Full-text search").args(json!({"type": "object", "properties": {"query": {"type": "string"}, "collection": {"type": "string"}, "limit": {"type": "integer"}}, "required": ["query"]})),
            move |_c, a| {
                let store = store.clone();
                async move {
                    let hits = store.search(a["query"].as_str().unwrap_or(""), a["collection"].as_str(), a["limit"].as_u64().unwrap_or(20) as usize).map_err(SqError::Other)?;
                    Ok(serde_json::to_value(hits)?)
                }
            },
        );
        let store = self.store.clone();
        self.bus.register_fn(
            CommandSpec::new("sq.facts", "Chronicle facts (as-of)").args(json!({"type": "object", "properties": {"subject": {"type": "string"}, "as_of": {"type": "string"}}, "required": ["subject"]})),
            move |_c, a| {
                let store = store.clone();
                async move { Ok(serde_json::to_value(store.facts_as_of(a["subject"].as_str().unwrap_or(""), a["as_of"].as_str()).map_err(SqError::Other)?)?) }
            },
        );
        let store = self.store.clone();
        self.bus.register_fn(
            CommandSpec::new("sq.kv.get", "Read a setting").args(json!({"type": "object", "properties": {"ns": {"type": "string"}, "key": {"type": "string"}}, "required": ["ns", "key"]})),
            move |_c, a| {
                let store = store.clone();
                async move { Ok(store.get(a["ns"].as_str().unwrap_or(""), a["key"].as_str().unwrap_or("")).map_err(SqError::Other)?.unwrap_or(Value::Null)) }
            },
        );
        let store = self.store.clone();
        self.bus.register_fn(
            CommandSpec::new("sq.kv.set", "Write a setting").mutating().args(json!({"type": "object", "properties": {"ns": {"type": "string"}, "key": {"type": "string"}, "value": {}}, "required": ["ns", "key", "value"]})),
            move |_c, a| {
                let store = store.clone();
                async move {
                    store.put(a["ns"].as_str().unwrap_or(""), a["key"].as_str().unwrap_or(""), &a["value"]).map_err(SqError::Other)?;
                    Ok(json!({"ok": true}))
                }
            },
        );
        self.bus.register_fn(
            CommandSpec::new("sq.expr", "Evaluate a ZEN expression").deterministic().args(json!({"type": "object", "properties": {"expr": {"type": "string"}, "context": {}}, "required": ["expr"]})),
            move |_c, a| async move { sq_expr::eval(a["expr"].as_str().unwrap_or(""), &a.get("context").cloned().unwrap_or(json!({}))).map_err(SqError::Other) },
        );
        let ai = self.ai.clone();
        self.bus.register_fn(
            CommandSpec::new("ai.chat", "Chat with the local model").args(json!({"type": "object", "properties": {"system": {"type": "string"}, "prompt": {"type": "string"}, "model": {"type": "string"}}, "required": ["prompt"]})),
            move |_c, a| {
                let ai = ai.clone();
                async move {
                    let mut req = sq_ai::ChatRequest::simple(a["system"].as_str().unwrap_or("You are a helpful, concise assistant."), a["prompt"].as_str().unwrap_or(""));
                    if let Some(m) = a["model"].as_str() {
                        req = req.model(m);
                    }
                    Ok(serde_json::to_value(ai.chat(req).await.map_err(SqError::Other)?)?)
                }
            },
        );
    }
}
