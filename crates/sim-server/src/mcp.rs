//! Minimal Model Context Protocol endpoint (JSON-RPC 2.0 over HTTP POST, stateless).
//! Every kernel command is exposed as an MCP tool, so any MCP client (goose, Claude, IDEs)
//! can drive every Superqvrn app through the same commands the GUI uses.

use axum::{extract::State, Json};
use serde_json::{json, Value};

use crate::Hub;

pub const PROTOCOL_VERSION: &str = "2025-06-18";

/// MCP tool names allow `[a-zA-Z0-9_-]`; commands use dots.
pub fn tool_name(command: &str) -> String {
    command.replace('.', "__")
}
pub fn command_name(tool: &str) -> String {
    tool.replace("__", ".")
}

/// Take a top-level `dataUrl` image out of a result as an MCP image content block.
fn image_block(v: &mut Value) -> Option<Value> {
    let url = v.get("dataUrl")?.as_str()?.to_string();
    let rest = url.strip_prefix("data:")?;
    let (mime, data) = rest.split_once(";base64,")?;
    if !mime.starts_with("image/") {
        return None;
    }
    let block = json!({"type": "image", "mimeType": mime, "data": data});
    v["dataUrl"] = json!(format!("<{mime} image, {} base64 chars>", data.len()));
    Some(block)
}

pub async fn handle(State(hub): State<Hub>, Json(req): Json<Value>) -> Json<Value> {
    Json(dispatch(&hub, req).await)
}

pub async fn dispatch(hub: &Hub, req: Value) -> Value {
    if let Value::Array(batch) = req {
        let mut out = vec![];
        for r in batch {
            let v = Box::pin(dispatch(hub, r)).await;
            if !v.is_null() {
                out.push(v);
            }
        }
        return Value::Array(out);
    }
    let id = req.get("id").cloned().unwrap_or(Value::Null);
    let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or(json!({}));
    let result: Result<Value, (i64, String)> = match method {
        "initialize" => Ok(json!({
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {"tools": {"listChanged": false}},
            "serverInfo": {"name": "superqvrn", "version": env!("CARGO_PKG_VERSION")},
            "instructions": "Superqvrn hub. Tools mirror kernel commands (dots become __). Tools of browser apps (e.g. sim__* from SuperSim) are present only while the app is open in a tab; call sq__apps to see connected apps."
        })),
        "notifications/initialized" | "notifications/cancelled" => return Value::Null,
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({"tools": hub.bus.specs().into_iter().map(|s| json!({
            "name": tool_name(&s.id),
            "title": s.title,
            "description": if s.description.is_empty() { s.title.clone() } else { s.description.clone() },
            "inputSchema": s.args_schema,
            "annotations": {"readOnlyHint": !s.mutates}
        })).collect::<Vec<_>>()})),
        "tools/call" => {
            let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            match hub.bus.invoke(&command_name(name), args, "mcp").await {
                Ok(mut v) => {
                    // An image result (`{dataUrl: "data:image/png;base64,â€¦", â€¦}`, e.g. sim.render.screenshot) becomes an
                    // MCP image block; the text / structured copies drop the base64.
                    let image = image_block(&mut v);
                    let mut content = vec![json!({"type": "text", "text": serde_json::to_string_pretty(&v).unwrap_or_default()})];
                    content.extend(image);
                    Ok(json!({
                        "content": content,
                        "structuredContent": if v.is_object() { v.clone() } else { json!({"result": v}) },
                        "isError": false
                    }))
                }
                Err(e) => Ok(json!({"content": [{"type": "text", "text": e.to_string()}], "isError": true})),
            }
        }
        other => Err((-32601, format!("method not found: {other}"))),
    };
    if id.is_null() {
        return Value::Null;
    }
    match result {
        Ok(r) => json!({"jsonrpc": "2.0", "id": id, "result": r}),
        Err((code, msg)) => json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": msg}}),
    }
}
