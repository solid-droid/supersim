use axum::{
    extract::{ws::{Message, WebSocket, WebSocketUpgrade}, Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sim_core::event::topic_matches;
use sim_core::SqError;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;

use crate::Hub;

pub fn router(hub: Hub) -> Router {
    let mut r = Router::new()
        .route("/api/health", get(health))
        .route("/api/commands", get(list_commands))
        .route("/api/commands/{id}", post(invoke))
        .route("/api/events", get(events_ws))
        .route("/api/apps/connect", get(crate::apps::connect_ws))
        .route("/mcp", post(crate::mcp::handle));
    for (name, dir) in hub.app_dirs.iter() {
        r = r.nest_service(&format!("/apps/{name}"), ServeDir::new(dir).append_index_html_on_directories(true));
    }
    r.layer(CorsLayer::permissive()).with_state(hub)
}

async fn health(State(hub): State<Hub>) -> Json<Value> {
    Json(json!({
        "ok": true,
        "name": "sim-server",
        "version": env!("CARGO_PKG_VERSION"),
        "workspace": hub.workspace.root.display().to_string(),
        "mode": hub.workspace.config.server.mode,
        "modules": hub.modules(),
        "commands": hub.bus.specs().len(),
    }))
}

async fn list_commands(State(hub): State<Hub>) -> Json<Value> {
    Json(serde_json::to_value(hub.bus.specs()).unwrap_or_default())
}

pub(crate) fn error_response(e: &SqError) -> Response {
    let status = match e {
        SqError::UnknownCommand(_) | SqError::NotFound(_) => StatusCode::NOT_FOUND,
        SqError::InvalidArgs { .. } | SqError::Validation { .. } | SqError::Config { .. } => StatusCode::BAD_REQUEST,
        SqError::NotDeterministic(_) => StatusCode::CONFLICT,
        _ => StatusCode::INTERNAL_SERVER_ERROR,
    };
    (status, Json(json!({"error": e.to_string()}))).into_response()
}

async fn invoke(State(hub): State<Hub>, Path(id): Path<String>, headers: HeaderMap, body: Option<Json<Value>>) -> Response {
    let caller = headers
        .get("x-sim-caller")
        .or_else(|| headers.get("x-sq-caller"))
        .and_then(|v| v.to_str().ok())
        .unwrap_or("http")
        .to_string();
    let args = body.map(|b| b.0).unwrap_or(Value::Null);
    match hub.bus.invoke(&id, args, &caller).await {
        Ok(v) => Json(json!({"result": v})).into_response(),
        Err(e) => error_response(&e),
    }
}

#[derive(Deserialize)]
struct EventQuery {
    #[serde(default)]
    topics: Option<String>,
}

async fn events_ws(State(hub): State<Hub>, Query(q): Query<EventQuery>, ws: WebSocketUpgrade) -> Response {
    let patterns: Vec<String> = q.topics.unwrap_or_else(|| "**".into()).split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    ws.on_upgrade(move |socket| stream_events(socket, hub, patterns))
}

async fn stream_events(mut socket: WebSocket, hub: Hub, patterns: Vec<String>) {
    let mut rx = hub.events.subscribe();
    let _ = socket.send(Message::Text(json!({"topic": "hello", "payload": {"modules": hub.modules()}}).to_string().into())).await;
    loop {
        tokio::select! {
            ev = rx.recv() => match ev {
                Ok(ev) => {
                    if patterns.iter().any(|p| topic_matches(p, &ev.topic)) {
                        let txt = serde_json::to_string(&ev).unwrap_or_default();
                        if socket.send(Message::Text(txt.into())).await.is_err() { break; }
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(_) => break,
            },
            msg = socket.recv() => match msg {
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                _ => {}
            }
        }
    }
}
