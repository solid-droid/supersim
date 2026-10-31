use futures::StreamExt;
use serde_json::{json, Value};
use sq_server::Hub;

async fn start() -> (String, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let hub = Hub::ephemeral(dir.path()).unwrap();
    let addr = sq_server::spawn(hub, "127.0.0.1:0".parse().unwrap()).await.unwrap();
    (format!("http://{addr}"), dir)
}

#[tokio::test]
async fn health_and_commands() {
    let (base, _d) = start().await;
    let c = reqwest::Client::new();
    let h: Value = c.get(format!("{base}/api/health")).send().await.unwrap().json().await.unwrap();
    assert_eq!(h["ok"], true);
    assert!(h["modules"].as_array().unwrap().iter().any(|m| m == "core"));
    let cmds: Value = c.get(format!("{base}/api/commands")).send().await.unwrap().json().await.unwrap();
    let ids: Vec<&str> = cmds.as_array().unwrap().iter().map(|c| c["id"].as_str().unwrap()).collect();
    assert!(ids.contains(&"sq.commands") && ids.contains(&"sq.search"));
}

#[tokio::test]
async fn invoke_commands_over_http() {
    let (base, _d) = start().await;
    let c = reqwest::Client::new();
    let r: Value = c.post(format!("{base}/api/commands/sq.expr")).json(&json!({"expr": "a * 2", "context": {"a": 21}})).send().await.unwrap().json().await.unwrap();
    assert_eq!(r["result"], 42);
    let bad = c.post(format!("{base}/api/commands/nope")).json(&json!({})).send().await.unwrap();
    assert_eq!(bad.status(), 404);
    let invalid = c.post(format!("{base}/api/commands/sq.expr")).json(&json!({})).send().await.unwrap();
    assert_eq!(invalid.status(), 400);
}

#[tokio::test]
async fn websocket_streams_events() {
    let (base, _d) = start().await;
    let ws_url = base.replace("http", "ws") + "/api/events?topics=test.**";
    let (mut ws, _) = tokio_tungstenite::connect_async(ws_url).await.unwrap();
    let hello = ws.next().await.unwrap().unwrap();
    assert!(hello.to_text().unwrap().contains("hello"));
}

#[tokio::test]
async fn mcp_tools() {
    let (base, _d) = start().await;
    let c = reqwest::Client::new();
    let init: Value = c.post(format!("{base}/mcp")).json(&json!({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})).send().await.unwrap().json().await.unwrap();
    assert_eq!(init["result"]["serverInfo"]["name"], "superqvrn");
    let list: Value = c.post(format!("{base}/mcp")).json(&json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})).send().await.unwrap().json().await.unwrap();
    let tools = list["result"]["tools"].as_array().unwrap();
    assert!(tools.iter().any(|t| t["name"] == "sq__commands"));
    let call: Value = c.post(format!("{base}/mcp")).json(&json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "sq__expr", "arguments": {"expr": "1 + 2"}}})).send().await.unwrap().json().await.unwrap();
    assert_eq!(call["result"]["structuredContent"]["result"], 3);
    let unknown: Value = c.post(format!("{base}/mcp")).json(&json!({"jsonrpc": "2.0", "id": 4, "method": "bogus"})).send().await.unwrap().json().await.unwrap();
    assert_eq!(unknown["error"]["code"], -32601);
}
