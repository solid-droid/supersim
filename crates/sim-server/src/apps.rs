//! App-provided commands. A browser app (SuperSim, â€¦) whose state lives in the page connects to
//! `GET /api/apps/connect` (WebSocket) and registers command specs; the hub adds each to the
//! `CommandBus` with a forwarding handler, so they show up in `/api/commands`, MCP `tools/list` and
//! `tools/call` like any Rust command (same validation + audit events).
//!
//! Protocol (JSON text frames):
//!
//! * app â†’ hub `{type:"register", app, instance?, commands:[CommandSpecâ€¦], timeout_ms?}` (re-send replaces the set)
//!   hub â†’ app `{type:"registered", commands:[idâ€¦], rejected:[{id, reason}â€¦]}`
//! * app â†’ hub `{type:"focus"}` â€“ this tab is now the preferred provider for its commands
//! * hub â†’ app `{type:"call", id, command, args, caller}`;
//!   app â†’ hub `{type:"result", id, result}` or `{type:"error", id, message}`
//! * app â†’ hub `{type:"emit", topic, payload}` â€“ published on the event bus as `<app>.<topic>`
//!
//! Several tabs may provide the same command: calls go to the most recently focused/registered live
//! provider; when it disconnects the next one takes over. When the last provider of a command goes,
//! the command is unregistered. Ids that collide with built-in (Rust) commands are rejected.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::response::Response;
use futures::{SinkExt, StreamExt};
use parking_lot::Mutex;
use serde_json::{json, Value};
use sim_core::{CommandBus, CommandSpec, EventBus, SqError};
use tokio::sync::{mpsc, oneshot};

use crate::Hub;

pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);

type Reply = Result<Value, String>;

struct Provider {
    app: String,
    instance: String,
    tx: mpsc::UnboundedSender<String>,
    specs: Vec<CommandSpec>,
    /// Higher = more recently focused/registered; routing prefers the highest.
    rank: u64,
    timeout: Duration,
    connected_at: String,
}

#[derive(Default)]
struct State_ {
    providers: HashMap<u64, Provider>,
    /// In-flight calls: call id â†’ (provider conn, reply slot).
    pending: HashMap<String, (u64, oneshot::Sender<Reply>)>,
    /// Command ids the registry put on the bus (so built-in ids are never shadowed or removed).
    owned: HashSet<String>,
}

/// Connected app providers. Cheap to clone.
#[derive(Clone)]
pub struct AppRegistry {
    state: Arc<Mutex<State_>>,
    seq: Arc<AtomicU64>,
    bus: CommandBus,
    events: EventBus,
}

impl AppRegistry {
    pub fn new(bus: CommandBus, events: EventBus) -> Self {
        Self { state: Default::default(), seq: Arc::new(AtomicU64::new(1)), bus, events }
    }

    fn next(&self) -> u64 {
        self.seq.fetch_add(1, Ordering::Relaxed)
    }

    /// Connected providers (for `sq.apps`).
    pub fn list(&self) -> Value {
        let st = self.state.lock();
        let top = st.providers.iter().max_by_key(|(_, p)| p.rank).map(|(c, _)| *c);
        let mut out: Vec<(u64, Value)> = st
            .providers
            .iter()
            .map(|(conn, p)| {
                (p.rank, json!({
                    "app": p.app,
                    "instance": p.instance,
                    "connectedAt": p.connected_at,
                    "focused": Some(*conn) == top,
                    "commands": p.specs.iter().map(|s| s.id.clone()).collect::<Vec<_>>(),
                }))
            })
            .collect();
        out.sort_by(|a, b| b.0.cmp(&a.0));
        Value::Array(out.into_iter().map(|(_, v)| v).collect())
    }

    /// Register (or replace) the command set of connection `conn`. Returns (accepted ids, rejected).
    fn register(&self, conn: u64, app: String, instance: String, tx: mpsc::UnboundedSender<String>, specs: Vec<CommandSpec>, timeout: Duration) -> (Vec<String>, Vec<Value>) {
        let mut accepted = vec![];
        let mut rejected = vec![];
        let mut keep = vec![];
        let previous: Vec<String>;
        {
            let mut st = self.state.lock();
            for s in specs {
                if s.id.is_empty() || s.id.starts_with("sq.") || (self.bus.has(&s.id) && !st.owned.contains(&s.id)) {
                    rejected.push(json!({"id": s.id, "reason": "id is empty, reserved or a built-in command"}));
                    continue;
                }
                accepted.push(s.id.clone());
                keep.push(s);
            }
            let rank = self.next();
            previous = st.providers.get(&conn).map(|p| p.specs.iter().map(|s| s.id.clone()).collect()).unwrap_or_default();
            let connected_at = st.providers.get(&conn).map(|p| p.connected_at.clone()).unwrap_or_else(sim_core::now);
            st.providers.insert(conn, Provider { app: app.clone(), instance, tx, specs: keep.clone(), rank, timeout, connected_at });
            for s in &keep {
                st.owned.insert(s.id.clone());
            }
        }
        // The newest registration's spec wins.
        for s in keep {
            self.forward(s);
        }
        let dropped: Vec<String> = previous.into_iter().filter(|id| !accepted.contains(id)).collect();
        self.release(&dropped);
        self.events.emit("apps.changed", json!({"app": app, "event": "registered", "commands": accepted.len()}));
        (accepted, rejected)
    }

    fn focus(&self, conn: u64) {
        let rank = self.next();
        if let Some(p) = self.state.lock().providers.get_mut(&conn) {
            p.rank = rank;
        }
    }

    /// Remove a provider: fail its in-flight calls, drop commands nobody else provides.
    fn disconnect(&self, conn: u64) {
        let (gone, app) = {
            let mut st = self.state.lock();
            let Some(p) = st.providers.remove(&conn) else { return };
            let ids: Vec<String> = st.pending.iter().filter(|(_, (c, _))| *c == conn).map(|(id, _)| id.clone()).collect();
            for id in ids {
                if let Some((_, slot)) = st.pending.remove(&id) {
                    let _ = slot.send(Err(format!("app `{}` disconnected before answering", p.app)));
                }
            }
            (p.specs.into_iter().map(|s| s.id).collect::<Vec<_>>(), p.app)
        };
        self.release(&gone);
        self.events.emit("apps.changed", json!({"app": app, "event": "disconnected"}));
    }

    /// For each id: unregister it if no provider offers it any more, else restore the best remaining spec.
    fn release(&self, ids: &[String]) {
        for id in ids {
            let best = {
                let mut st = self.state.lock();
                let best = st.providers.values().filter_map(|p| p.specs.iter().find(|s| &s.id == id).map(|s| (p.rank, s.clone()))).max_by_key(|(r, _)| *r).map(|(_, s)| s);
                if best.is_none() {
                    st.owned.remove(id);
                }
                best
            };
            match best {
                Some(spec) => self.forward(spec),
                None => {
                    self.bus.unregister(id);
                }
            }
        }
    }

    fn resolve(&self, call: &str, reply: Reply) {
        if let Some((_, slot)) = self.state.lock().pending.remove(call) {
            let _ = slot.send(reply);
        }
    }

    /// Forward a call to the preferred live provider of `command` and await its answer.
    pub async fn call(&self, command: &str, args: Value, caller: &str) -> Result<Value, SqError> {
        let call_id = sim_core::new_id();
        let (tx, rx) = oneshot::channel();
        let (app, timeout) = {
            let mut st = self.state.lock();
            let mut offering: Vec<(&u64, &Provider)> = st.providers.iter().filter(|(_, p)| p.specs.iter().any(|s| s.id == command)).collect();
            offering.sort_by(|a, b| b.1.rank.cmp(&a.1.rank));
            let msg = json!({"type": "call", "id": call_id, "command": command, "args": args, "caller": caller}).to_string();
            // Fall back past providers whose socket already closed.
            let Some((conn, p)) = offering.into_iter().find(|(_, p)| p.tx.send(msg.clone()).is_ok()) else {
                return Err(SqError::Other(anyhow::anyhow!("no app is connected to provide `{command}` (open the app in a browser tab)")));
            };
            let (conn, app, timeout) = (*conn, p.app.clone(), p.timeout);
            st.pending.insert(call_id.clone(), (conn, tx));
            (app, timeout)
        };
        let out = tokio::time::timeout(timeout, rx).await;
        match out {
            Ok(Ok(Ok(v))) => Ok(v),
            Ok(Ok(Err(msg))) => Err(SqError::Other(anyhow::anyhow!(msg))),
            Ok(Err(_)) => Err(SqError::Other(anyhow::anyhow!("app `{app}` dropped the call"))),
            Err(_) => {
                self.state.lock().pending.remove(&call_id);
                Err(SqError::Other(anyhow::anyhow!("app `{app}` did not answer `{command}` within {}s", timeout.as_secs())))
            }
        }
    }
}

impl AppRegistry {
    /// Put `spec` on the bus with a handler that forwards to the app (the bus validates args first).
    fn forward(&self, spec: CommandSpec) {
        let (reg, id) = (self.clone(), spec.id.clone());
        self.bus.register_fn(spec, move |ctx, args| {
            let (reg, id) = (reg.clone(), id.clone());
            async move { reg.call(&id, args, &ctx.caller).await }
        });
    }
}

/// `sq.apps` â€“ list connected app providers.
pub fn register(bus: &CommandBus, reg: AppRegistry) {
    bus.register_fn(
        CommandSpec::new("sim.apps", "Connected apps").describe("Apps connected to the hub that provide commands (e.g. SuperSim's sim.* tools), most recently focused first."),
        move |_c, _a| {
            let reg = reg.clone();
            async move { Ok(reg.list()) }
        },
    );
}

pub async fn connect_ws(State(hub): State<Hub>, ws: WebSocketUpgrade) -> Response {
    ws.max_message_size(64 << 20).on_upgrade(move |socket| serve(socket, hub.apps.clone()))
}

static CONN: AtomicU64 = AtomicU64::new(1);

async fn serve(socket: WebSocket, reg: AppRegistry) {
    let conn = CONN.fetch_add(1, Ordering::Relaxed);
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let writer = tokio::spawn(async move {
        while let Some(m) = rx.recv().await {
            if sink.send(Message::Text(m.into())).await.is_err() {
                break;
            }
        }
    });
    let mut app_name = String::new();
    while let Some(Ok(msg)) = stream.next().await {
        let text = match msg {
            Message::Text(t) => t.to_string(),
            Message::Close(_) => break,
            _ => continue,
        };
        let Ok(v) = serde_json::from_str::<Value>(&text) else { continue };
        match v["type"].as_str().unwrap_or("") {
            "register" => {
                app_name = v["app"].as_str().unwrap_or("app").to_string();
                let instance = v["instance"].as_str().map(str::to_string).unwrap_or_else(|| conn.to_string());
                let specs: Vec<CommandSpec> = v["commands"].as_array().map(|a| a.iter().filter_map(|s| serde_json::from_value(s.clone()).ok()).collect()).unwrap_or_default();
                let timeout = v["timeout_ms"].as_u64().map(Duration::from_millis).unwrap_or(DEFAULT_TIMEOUT);
                let (accepted, rejected) = reg.register(conn, app_name.clone(), instance, tx.clone(), specs, timeout);
                let _ = tx.send(json!({"type": "registered", "commands": accepted, "rejected": rejected}).to_string());
            }
            "focus" => reg.focus(conn),
            "result" => reg.resolve(v["id"].as_str().unwrap_or(""), Ok(v.get("result").cloned().unwrap_or(Value::Null))),
            "error" => reg.resolve(v["id"].as_str().unwrap_or(""), Err(v["message"].as_str().unwrap_or("app error").to_string())),
            "emit" if !app_name.is_empty() => {
                if let Some(topic) = v["topic"].as_str() {
                    reg.events.emit(format!("{app_name}.{topic}"), v.get("payload").cloned().unwrap_or(Value::Null));
                }
            }
            "ping" => {
                let _ = tx.send(json!({"type": "pong"}).to_string());
            }
            _ => {}
        }
    }
    reg.disconnect(conn);
    writer.abort();
}
