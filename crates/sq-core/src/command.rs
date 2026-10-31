//! The Command bus. Every capability in every app is a named command with a JSON-Schema'd
//! argument object. The GUI, the `sq` CLI, MCP, scripts, rules and AI agents all invoke the
//! same commands – that single path gives undo/audit/automation for free.

use std::collections::BTreeMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;

use async_trait::async_trait;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{error::SqError, event::EventBus, SqResult};

/// Public description of a command (served to UIs, CLI help and MCP `tools/list`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandSpec {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    /// JSON Schema for the args object.
    #[serde(default = "empty_object_schema")]
    pub args_schema: Value,
    /// Safe to run inside deterministic contexts (simulation, game replay).
    #[serde(default)]
    pub deterministic: bool,
    /// Mutates state (shown with a different affordance; may require approval in Hoop policies).
    #[serde(default)]
    pub mutates: bool,
}

fn empty_object_schema() -> Value {
    json!({"type": "object"})
}

impl CommandSpec {
    pub fn new(id: impl Into<String>, title: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            title: title.into(),
            description: String::new(),
            args_schema: empty_object_schema(),
            deterministic: false,
            mutates: false,
        }
    }
    pub fn describe(mut self, d: impl Into<String>) -> Self {
        self.description = d.into();
        self
    }
    pub fn args(mut self, schema: Value) -> Self {
        self.args_schema = schema;
        self
    }
    pub fn deterministic(mut self) -> Self {
        self.deterministic = true;
        self
    }
    pub fn mutating(mut self) -> Self {
        self.mutates = true;
        self
    }
}

/// Context passed to every command invocation.
#[derive(Clone)]
pub struct CommandCtx {
    pub bus: CommandBus,
    pub events: EventBus,
    /// Who invoked it (`cli`, `gui`, `mcp`, `hoop:<run>`, …) – recorded in the audit event.
    pub caller: String,
    pub deterministic: bool,
}

#[async_trait]
pub trait CommandHandler: Send + Sync {
    async fn call(&self, ctx: CommandCtx, args: Value) -> SqResult<Value>;
}

type BoxFut = Pin<Box<dyn Future<Output = SqResult<Value>> + Send>>;

struct FnHandler<F>(F);

#[async_trait]
impl<F> CommandHandler for FnHandler<F>
where
    F: Fn(CommandCtx, Value) -> BoxFut + Send + Sync,
{
    async fn call(&self, ctx: CommandCtx, args: Value) -> SqResult<Value> {
        (self.0)(ctx, args).await
    }
}

struct Entry {
    spec: CommandSpec,
    handler: Arc<dyn CommandHandler>,
    validator: Option<Arc<jsonschema::Validator>>,
}

#[derive(Clone)]
pub struct CommandBus {
    inner: Arc<RwLock<BTreeMap<String, Entry>>>,
    events: EventBus,
}

impl CommandBus {
    pub fn new(events: EventBus) -> Self {
        Self { inner: Default::default(), events }
    }

    pub fn events(&self) -> &EventBus {
        &self.events
    }

    pub fn register(&self, spec: CommandSpec, handler: Arc<dyn CommandHandler>) {
        let validator = jsonschema::validator_for(&spec.args_schema).ok().map(Arc::new);
        self.inner.write().insert(spec.id.clone(), Entry { spec, handler, validator });
    }

    /// Register an async closure: `bus.register_fn(spec, |ctx, args| async move { Ok(json!({})) })`.
    pub fn register_fn<F, Fut>(&self, spec: CommandSpec, f: F)
    where
        F: Fn(CommandCtx, Value) -> Fut + Send + Sync + 'static,
        Fut: Future<Output = SqResult<Value>> + Send + 'static,
    {
        let f = Arc::new(f);
        let handler = FnHandler(move |ctx, args| {
            let f = f.clone();
            Box::pin(async move { f(ctx, args).await }) as BoxFut
        });
        self.register(spec, Arc::new(handler));
    }

    /// Remove a command (app-provided commands go away when their provider disconnects). Returns whether it existed.
    pub fn unregister(&self, id: &str) -> bool {
        self.inner.write().remove(id).is_some()
    }

    pub fn specs(&self) -> Vec<CommandSpec> {
        self.inner.read().values().map(|e| e.spec.clone()).collect()
    }

    pub fn spec(&self, id: &str) -> Option<CommandSpec> {
        self.inner.read().get(id).map(|e| e.spec.clone())
    }

    pub fn has(&self, id: &str) -> bool {
        self.inner.read().contains_key(id)
    }

    /// Invoke a command by id. Validates args, enforces determinism, emits audit events.
    pub async fn invoke(&self, id: &str, args: Value, caller: &str) -> SqResult<Value> {
        self.invoke_with(id, args, caller, false).await
    }

    pub async fn invoke_with(&self, id: &str, args: Value, caller: &str, deterministic: bool) -> SqResult<Value> {
        let (handler, spec, validator) = {
            let map = self.inner.read();
            let e = map.get(id).ok_or_else(|| SqError::UnknownCommand(id.to_string()))?;
            (e.handler.clone(), e.spec.clone(), e.validator.clone())
        };
        if deterministic && !spec.deterministic {
            return Err(SqError::NotDeterministic(id.to_string()));
        }
        let args = if args.is_null() { json!({}) } else { args };
        if let Some(v) = validator {
            let errors: Vec<String> = v.iter_errors(&args).map(|e| format!("{} at {}", e, e.instance_path())).collect();
            if !errors.is_empty() {
                return Err(SqError::InvalidArgs { command: id.to_string(), message: errors.join("; ") });
            }
        }
        let ctx = CommandCtx { bus: self.clone(), events: self.events.clone(), caller: caller.to_string(), deterministic };
        let result = handler.call(ctx, args.clone()).await;
        self.events.emit(
            if result.is_ok() { "command.done" } else { "command.failed" },
            json!({
                "command": id,
                "caller": caller,
                "mutates": spec.mutates,
                "error": result.as_ref().err().map(|e| e.to_string()),
            }),
        );
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bus() -> CommandBus {
        let b = CommandBus::new(EventBus::default());
        b.register_fn(
            CommandSpec::new("math.add", "Add").deterministic().args(json!({
                "type": "object",
                "properties": {"a": {"type": "number"}, "b": {"type": "number"}},
                "required": ["a", "b"]
            })),
            |_ctx, args| async move { Ok(json!(args["a"].as_f64().unwrap() + args["b"].as_f64().unwrap())) },
        );
        b.register_fn(CommandSpec::new("clock.now", "Now"), |_c, _a| async move { Ok(json!(crate::now())) });
        b
    }

    #[tokio::test]
    async fn invoke_and_validate() {
        let b = bus();
        assert_eq!(b.invoke("math.add", json!({"a": 2, "b": 3}), "test").await.unwrap(), json!(5.0));
        let err = b.invoke("math.add", json!({"a": 2}), "test").await.unwrap_err();
        assert!(matches!(err, SqError::InvalidArgs { .. }), "{err}");
        assert!(matches!(b.invoke("nope", json!({}), "t").await, Err(SqError::UnknownCommand(_))));
    }

    #[tokio::test]
    async fn determinism_is_enforced() {
        let b = bus();
        assert!(b.invoke_with("math.add", json!({"a": 1, "b": 1}), "sim", true).await.is_ok());
        assert!(matches!(b.invoke_with("clock.now", json!({}), "sim", true).await, Err(SqError::NotDeterministic(_))));
    }

    #[tokio::test]
    async fn emits_audit_events() {
        let b = bus();
        let mut rx = b.events().subscribe();
        b.invoke("math.add", json!({"a": 1, "b": 1}), "gui").await.unwrap();
        let e = rx.recv().await.unwrap();
        assert_eq!(e.topic, "command.done");
        assert_eq!(e.payload["caller"], "gui");
    }

    #[tokio::test]
    async fn unregister_removes_command() {
        let b = bus();
        assert!(b.unregister("clock.now"));
        assert!(!b.has("clock.now") && !b.unregister("clock.now"));
        assert!(matches!(b.invoke("clock.now", json!({}), "t").await, Err(SqError::UnknownCommand(_))));
    }

    #[tokio::test]
    async fn commands_can_call_commands() {
        let b = bus();
        b.register_fn(CommandSpec::new("math.double", "Double"), |ctx, args| async move {
            let x = args["x"].clone();
            ctx.bus.invoke("math.add", json!({"a": x, "b": x}), "math.double").await
        });
        assert_eq!(b.invoke("math.double", json!({"x": 4}), "t").await.unwrap(), json!(8.0));
    }
}
