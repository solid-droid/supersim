use std::path::PathBuf;
use std::sync::Arc;

use serde_json::json;
use sim_ai::Ai;
use sim_core::{schema::SchemaRegistry, CommandBus, CommandSpec, EventBus, Workspace};

/// A pluggable module (SuperSim, pluginsâ€¦).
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
    pub ai: Ai,
    pub schemas: SchemaRegistry,
    /// Browser apps that provide commands over `/api/apps/connect`.
    pub apps: crate::apps::AppRegistry,
    modules: Arc<parking_lot::Mutex<Vec<String>>>,
    /// Directories with built app UIs to serve at `/apps/{name}`.
    pub app_dirs: Arc<Vec<(String, PathBuf)>>,
}

impl Hub {
    /// Open a hub on a workspace folder.
    pub fn open(root: impl Into<PathBuf>) -> anyhow::Result<Self> {
        let ws = Workspace::open(root)?;
        Self::with_workspace(ws)
    }

    /// In-memory hub (tests, ephemeral sessions).
    pub fn ephemeral(root: impl Into<PathBuf>) -> anyhow::Result<Self> {
        let ws = Workspace::open(root)?;
        Self::with_workspace(ws)
    }

    fn with_workspace(ws: Workspace) -> anyhow::Result<Self> {
        let events = EventBus::default();
        let bus = CommandBus::new(events.clone());
        let ai = Ai::from_config(&ws.config.ai);
        let apps = crate::apps::AppRegistry::new(bus.clone(), events.clone());
        let hub = Self {
            workspace: Arc::new(ws),
            bus,
            events,
            ai,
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
        self.schemas.register::<sim_core::WorkspaceConfig>("workspace");
        self.modules.lock().push("core".into());
        crate::fs::register(&self.bus, &self.workspace.root);
        crate::sys::register(&self.bus);
        crate::apps::register(&self.bus, self.apps.clone());

        let bus = self.bus.clone();
        self.bus.register_fn(CommandSpec::new("sim.commands", "List all commands").deterministic(), move |_c, _a| {
            let bus = bus.clone();
            async move { Ok(serde_json::to_value(bus.specs())?) }
        });
        let ws = self.workspace.clone();
        self.bus.register_fn(CommandSpec::new("sim.workspace", "Workspace info"), move |_c, _a| {
            let ws = ws.clone();
            async move { Ok(json!({"root": ws.root.display().to_string(), "config": ws.config})) }
        });
        let schemas = self.schemas.clone();
        let ws = self.workspace.clone();
        self.bus.register_fn(
            CommandSpec::new("sim.schema.export", "Export JSON Schemas").describe("Write every config kind's JSON Schema to .sim/schemas for editor autocomplete.").mutating(),
            move |_c, _a| {
                let (schemas, ws) = (schemas.clone(), ws.clone());
                async move {
                    let dir = ws.state_dir().join("schemas");
                    let n = schemas.export(&dir)?;
                    Ok(json!({"exported": n, "dir": dir.display().to_string(), "kinds": schemas.kinds()}))
                }
            },
        );
        let ai = self.ai.clone();
        self.bus.register_fn(
            CommandSpec::new("ai.chat", "Chat with the local model").args(json!({"type": "object", "properties": {"system": {"type": "string"}, "prompt": {"type": "string"}, "model": {"type": "string"}}, "required": ["prompt"]})),
            move |_c, a| {
                let ai = ai.clone();
                async move {
                    let mut req = sim_ai::ChatRequest::simple(a["system"].as_str().unwrap_or("You are a helpful, concise assistant."), a["prompt"].as_str().unwrap_or(""));
                    if let Some(m) = a["model"].as_str() {
                        req = req.model(m);
                    }
                    Ok(serde_json::to_value(ai.chat(req).await.map_err(sim_core::SqError::Other)?)?)
                }
            },
        );
    }
}
