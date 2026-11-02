//! App-provided commands: a WebSocket "app" registers commands, MCP lists and calls them through the hub.

use futures::{SinkExt, StreamExt};
use serde_json::{json, Value};
use sim_server::Hub;
use tokio_tungstenite::tungstenite::Message;

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn start() -> (String, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let hub = Hub::ephemeral(dir.path()).unwrap();
    let addr = sim_server::spawn(hub, "127.0.0.1:0".parse().unwrap()).await.unwrap();
    (format!("http://{addr}"), dir)
}

async fn recv(ws: &mut Ws) -> Value {
    loop {
        let m = tokio::time::timeout(std::time::Duration::from_secs(5), ws.next()).await.unwrap().unwrap().unwrap();
        if let Message::Text(t) = m {
            return serde_json::from_str(&t).unwrap();
        }
    }
}

async fn send(ws: &mut Ws, v: Value) {
    ws.send(Message::Text(v.to_string().into())).await.unwrap();
}

/// Connect a fake app that registers `commands` (ids) and returns the socket after `registered`.
async fn connect(base: &str, instance: &str, ids: &[&str]) -> (Ws, Value) {
    let (mut ws, _) = tokio_tungstenite::connect_async(base.replace("http", "ws") + "/api/apps/connect").await.unwrap();
    let specs: Vec<Value> = ids
        .iter()
        .map(|id| json!({"id": id, "title": id, "description": format!("test {id}"), "args_schema": {"type": "object", "properties": {"x": {"type": "number"}}}, "mutates": id.ends_with("set")}))
        .collect();
    send(&mut ws, json!({"type": "register", "app": "testapp", "instance": instance, "commands": specs})).await;
    let reg = recv(&mut ws).await;
    assert_eq!(reg["type"], "registered");
    (ws, reg)
}

/// Answer one call with `{who, args}` and return the call message.
async fn answer(ws: &mut Ws, who: &str) -> Value {
    let call = recv(ws).await;
    assert_eq!(call["type"], "call");
    send(ws, json!({"type": "result", "id": call["id"], "result": {"who": who, "args": call["args"]}})).await;
    call
}

async fn mcp(base: &str, body: Value) -> Value {
    reqwest::Client::new().post(format!("{base}/mcp")).json(&body).send().await.unwrap().json().await.unwrap()
}

async fn tool_names(base: &str) -> Vec<String> {
    let list = mcp(base, json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})).await;
    list["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap().to_string()).collect()
}

#[tokio::test]
async fn app_commands_appear_in_mcp_and_forward_calls() {
    let (base, _d) = start().await;
    assert!(!tool_names(&base).await.contains(&"t__echo".to_string()));
    let (mut ws, reg) = connect(&base, "a", &["t.echo", "t.set", "sq.evil", "sim.commands"]).await;
    assert_eq!(reg["commands"], json!(["t.echo", "t.set"]));
    assert_eq!(reg["rejected"].as_array().unwrap().len(), 2, "reserved + built-in ids are rejected");

    let names = tool_names(&base).await;
    assert!(names.contains(&"t__echo".to_string()) && names.contains(&"t__set".to_string()));
    let list = mcp(&base, json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"})).await;
    let set = list["result"]["tools"].as_array().unwrap().iter().find(|t| t["name"] == "t__set").unwrap().clone();
    assert_eq!(set["annotations"]["readOnlyHint"], false);

    let base2 = base.clone();
    let call = tokio::spawn(async move { mcp(&base2, json!({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "t__echo", "arguments": {"x": 7}}})).await });
    let msg = answer(&mut ws, "a").await;
    assert_eq!(msg["command"], "t.echo");
    assert_eq!(msg["caller"], "mcp");
    let out = call.await.unwrap();
    assert_eq!(out["result"]["structuredContent"], json!({"who": "a", "args": {"x": 7}}));

    // Args are validated by the hub before reaching the app.
    let bad = mcp(&base, json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "t__echo", "arguments": {"x": "no"}}})).await;
    assert_eq!(bad["result"]["isError"], true);

    // App errors surface as tool errors.
    let base2 = base.clone();
    let call = tokio::spawn(async move { mcp(&base2, json!({"jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": {"name": "t__set", "arguments": {}}})).await });
    let c = recv(&mut ws).await;
    send(&mut ws, json!({"type": "error", "id": c["id"], "message": "nope: make a copy"})).await;
    let out = call.await.unwrap();
    assert_eq!(out["result"]["isError"], true);
    assert!(out["result"]["content"][0]["text"].as_str().unwrap().contains("make a copy"));

    // sq.apps lists the provider.
    let apps: Value = reqwest::Client::new().post(format!("{base}/api/commands/sq.apps")).send().await.unwrap().json().await.unwrap();
    assert_eq!(apps["result"][0]["app"], "testapp");
    assert_eq!(apps["result"][0]["focused"], true);

    // Disconnect removes the tools.
    ws.close(None).await.unwrap();
    drop(ws);
    for _ in 0..50 {
        if !tool_names(&base).await.contains(&"t__echo".to_string()) { break; }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    assert!(!tool_names(&base).await.contains(&"t__echo".to_string()));
    let gone: Value = reqwest::Client::new().post(format!("{base}/api/commands/t.echo")).json(&json!({})).send().await.unwrap().json().await.unwrap();
    assert!(gone["error"].as_str().unwrap().contains("unknown command"));
}

#[tokio::test]
async fn routes_to_focused_provider_and_falls_back() {
    let (base, _d) = start().await;
    let (mut a, _) = connect(&base, "a", &["t.echo"]).await;
    let (mut b, _) = connect(&base, "b", &["t.echo"]).await;
    let c = reqwest::Client::new();
    let url = format!("{base}/api/commands/t.echo");

    // Most recently registered (b) wins.
    let req = tokio::spawn({ let (c, url) = (c.clone(), url.clone()); async move { c.post(url).json(&json!({})).send().await.unwrap().json::<Value>().await.unwrap() } });
    answer(&mut b, "b").await;
    assert_eq!(req.await.unwrap()["result"]["who"], "b");

    // Focus moves routing to a.
    send(&mut a, json!({"type": "focus"})).await;
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    let req = tokio::spawn({ let (c, url) = (c.clone(), url.clone()); async move { c.post(url).json(&json!({})).send().await.unwrap().json::<Value>().await.unwrap() } });
    answer(&mut a, "a").await;
    assert_eq!(req.await.unwrap()["result"]["who"], "a");

    // a goes away: b takes over and the command stays registered.
    a.close(None).await.unwrap();
    drop(a);
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    assert!(tool_names(&base).await.contains(&"t__echo".to_string()));
    let req = tokio::spawn({ let (c, url) = (c.clone(), url.clone()); async move { c.post(url).json(&json!({})).send().await.unwrap().json::<Value>().await.unwrap() } });
    answer(&mut b, "b").await;
    assert_eq!(req.await.unwrap()["result"]["who"], "b");
}

#[tokio::test]
async fn image_results_become_mcp_image_blocks() {
    let (base, _d) = start().await;
    let (mut ws, _) = connect(&base, "a", &["t.shot"]).await;
    let base2 = base.clone();
    let call = tokio::spawn(async move { mcp(&base2, json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": "t__shot", "arguments": {}}})).await });
    let c = recv(&mut ws).await;
    send(&mut ws, json!({"type": "result", "id": c["id"], "result": {"dataUrl": "data:image/png;base64,AAAA", "width": 2}})).await;
    let out = call.await.unwrap();
    let content = out["result"]["content"].as_array().unwrap();
    assert_eq!(content[1], json!({"type": "image", "mimeType": "image/png", "data": "AAAA"}));
    assert_eq!(out["result"]["structuredContent"]["width"], 2);
    assert!(!out["result"]["structuredContent"]["dataUrl"].as_str().unwrap().contains("AAAA"));
}

#[tokio::test]
async fn emits_app_events() {
    let (base, _d) = start().await;
    let (mut ev, _) = tokio_tungstenite::connect_async(base.replace("http", "ws") + "/api/events?topics=testapp.**").await.unwrap();
    let _hello = recv(&mut ev).await;
    let (mut ws, _) = connect(&base, "a", &["t.echo"]).await;
    send(&mut ws, json!({"type": "emit", "topic": "scene.changed", "payload": {"n": 1}})).await;
    let e = recv(&mut ev).await;
    assert_eq!(e["topic"], "testapp.scene.changed");
    assert_eq!(e["payload"]["n"], 1);
}
