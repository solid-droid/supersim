//! `sim-server` â€” the local central hub.
//!
//! One process (embedded in an app, standalone `sq server`, or always-on) hosts every module's
//! commands behind one API:
//!
//! * `GET  /api/health` â€“ status
//! * `GET  /api/commands` â€“ command specs (drives palettes, CLI help, MCP tools)
//! * `POST /api/commands/{id}` â€“ invoke with a JSON args body
//! * `GET  /api/events?topics=hoop.**,fs.changed` â€“ WebSocket event stream
//! * `POST /mcp` â€“ Model Context Protocol (JSON-RPC: initialize, tools/list, tools/call)
//! * `GET  /api/apps/connect` â€“ WebSocket for browser apps that provide commands (see [`apps`])
//! * `/apps/{name}/â€¦` â€“ serves built app UIs on the LAN (browser cockpits)

pub mod apps;
pub mod fs;
pub mod hub;
pub mod mcp;
pub mod routes;
pub mod sys;

pub use hub::{Hub, Module};

/// Start serving on `addr`. Returns when the server stops.
pub async fn serve(hub: Hub, addr: std::net::SocketAddr) -> anyhow::Result<()> {
    let app = routes::router(hub.clone());
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("sim-server listening on http://{}", listener.local_addr()?);
    hub.events.emit("server.started", serde_json::json!({"addr": listener.local_addr()?.to_string()}));
    axum::serve(listener, app).await?;
    Ok(())
}

/// Bind to an ephemeral port and serve in the background (embedded mode, tests). Returns the address.
pub async fn spawn(hub: Hub, addr: std::net::SocketAddr) -> anyhow::Result<std::net::SocketAddr> {
    let app = routes::router(hub.clone());
    let listener = tokio::net::TcpListener::bind(addr).await?;
    let local = listener.local_addr()?;
    tokio::spawn(async move {
        if let Err(e) = axum::serve(listener, app).await {
            tracing::error!("sim-server stopped: {e}");
        }
    });
    Ok(local)
}
