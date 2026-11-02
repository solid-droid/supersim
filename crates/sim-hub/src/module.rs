//! The hub module: the player database as `simhub.*` commands (MCP tools too, like every hub command).
//! The hub listens on this machine only; region servers and the game master app call these for players.

use crate::Players;
use serde_json::{Value, json};
use sim_core::{CommandSpec, SqError};
use sim_server::{Hub, Module};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

pub struct SimModule;

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn text(a: &Value, key: &str) -> Result<String, SqError> {
    a.get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| SqError::InvalidArgs { command: "simhub".into(), message: format!("missing `{key}`") })
}

fn fail(error: anyhow::Error) -> SqError {
    SqError::Other(error)
}

fn args(properties: Value, required: &[&str]) -> Value {
    json!({ "type": "object", "properties": properties, "required": required })
}

impl Module for SimModule {
    fn name(&self) -> &str {
        "simhub"
    }

    fn register(&self, hub: &Hub) {
        let players = match Players::open(&hub.workspace.state_dir().join("sim-players.db")) {
            Ok(players) => Arc::new(players),
            Err(error) => {
                tracing::warn!("simhub: player database unavailable: {error}");
                return;
            }
        };
        let bus = &hub.bus;
        let s = json!({ "type": "string" });
        let n = json!({ "type": "integer" });
        let b = json!({ "type": "boolean" });

        macro_rules! command {
            ($id:expr, $title:expr, $schema:expr, $mutates:expr, |$p:ident, $c:ident, $a:ident| $body:expr) => {{
                let players = players.clone();
                let spec = CommandSpec::new($id, $title).args($schema);
                // Changes are marked as such (MCP clients see which tools change things).
                let spec = if $mutates { spec.mutating() } else { spec };
                bus.register_fn(spec, move |$c, $a| {
                    let $p = players.clone();
                    async move { $body }
                });
            }};
        }

        command!("simhub.publicKey", "SuperSim: the hub's session-signing public key", args(json!({}), &[]), false, |p, _c, _a| Ok(json!(p.public_key())));
        command!("simhub.account.create", "SuperSim: create a player account", args(json!({ "name": s, "password": s }), &["name", "password"]), true, |p, _c, a| {
            Ok(json!({ "account": p.create_account(&text(&a, "name")?, &text(&a, "password")?, now()).map_err(fail)? }))
        });
        command!("simhub.login", "SuperSim: log in, get a signed session token", args(json!({ "name": s, "password": s }), &["name", "password"]), true, |p, _c, a| {
            let (token, claims) = p.login(&text(&a, "name")?, &text(&a, "password")?, now()).map_err(fail)?;
            Ok(json!({ "token": token, "claims": claims }))
        });
        command!("simhub.verify", "SuperSim: check a session token", args(json!({ "token": s }), &["token"]), false, |p, _c, a| {
            Ok(serde_json::to_value(p.verify(&text(&a, "token")?, now()).map_err(fail)?)?)
        });
        command!("simhub.accounts", "SuperSim: player accounts (Player View)", args(json!({}), &[]), false, |p, _c, _a| Ok(json!(p.accounts().map_err(fail)?)));
        command!("simhub.role", "SuperSim: give or take a role", args(json!({ "account": s, "role": s, "on": b }), &["account", "role", "on"]), true, |p, c, a| {
            p.set_role(&c.caller, &text(&a, "account")?, &text(&a, "role")?, a["on"].as_bool().unwrap_or(true), now()).map_err(fail)?;
            Ok(json!({ "ok": true }))
        });
        command!("simhub.grant", "SuperSim: grant a capability (optionally until a time, ms)", args(json!({ "account": s, "cap": s, "expires": n }), &["account", "cap"]), true, |p, c, a| {
            p.grant(&c.caller, &text(&a, "account")?, &text(&a, "cap")?, a["expires"].as_i64(), now()).map_err(fail)?;
            Ok(json!({ "ok": true }))
        });
        command!("simhub.caps", "SuperSim: a player's current grants", args(json!({ "account": s }), &["account"]), false, |p, _c, a| Ok(json!(p.caps(&text(&a, "account")?, now()).map_err(fail)?)));
        command!("simhub.title", "SuperSim: give or take a title", args(json!({ "account": s, "title": s, "on": b }), &["account", "title", "on"]), true, |p, c, a| {
            p.set_title(&c.caller, &text(&a, "account")?, &text(&a, "title")?, a["on"].as_bool().unwrap_or(true), now()).map_err(fail)?;
            Ok(json!({ "ok": true }))
        });
        command!("simhub.ban", "SuperSim: ban a player until a time (ms)", args(json!({ "account": s, "until": n, "reason": s }), &["account", "until", "reason"]), true, |p, c, a| {
            p.ban(&c.caller, &text(&a, "account")?, a["until"].as_i64().unwrap_or(0), &text(&a, "reason")?, now()).map_err(fail)?;
            Ok(json!({ "ok": true }))
        });
        command!("simhub.item", "SuperSim: add (or take, negative) items", args(json!({ "account": s, "item": s, "count": n }), &["account", "item", "count"]), true, |p, c, a| {
            Ok(json!({ "count": p.add_item(&c.caller, &text(&a, "account")?, &text(&a, "item")?, a["count"].as_i64().unwrap_or(0), now()).map_err(fail)? }))
        });
        command!("simhub.inventory", "SuperSim: a player's items", args(json!({ "account": s }), &["account"]), false, |p, _c, a| Ok(json!(p.inventory(&text(&a, "account")?).map_err(fail)?)));
        command!("simhub.ledger.append", "SuperSim: append to a player's ledger", args(json!({ "account": s, "amount": n, "currency": s, "reason": s, "ref": s }), &["account", "amount", "currency", "reason"]), true, |p, c, a| {
            let reference = a["ref"].as_str().unwrap_or("").to_string();
            Ok(json!({ "id": p.ledger_append(&c.caller, &text(&a, "account")?, a["amount"].as_i64().unwrap_or(0), &text(&a, "currency")?, &text(&a, "reason")?, &reference, now()).map_err(fail)? }))
        });
        command!("simhub.balance", "SuperSim: a player's balance in a currency", args(json!({ "account": s, "currency": s }), &["account", "currency"]), false, |p, _c, a| {
            Ok(json!(p.balance(&text(&a, "account")?, &text(&a, "currency")?).map_err(fail)?))
        });
        command!("simhub.export", "SuperSim: everything kept about a player", args(json!({ "account": s }), &["account"]), false, |p, _c, a| Ok(p.export(&text(&a, "account")?).map_err(fail)?));
        command!("simhub.delete", "SuperSim: delete a player's personal data", args(json!({ "account": s }), &["account"]), true, |p, c, a| {
            p.delete(&c.caller, &text(&a, "account")?, now()).map_err(fail)?;
            Ok(json!({ "ok": true }))
        });
        command!("simhub.audit", "SuperSim: the audit log, newest first", args(json!({ "limit": n }), &[]), false, |p, _c, a| {
            Ok(serde_json::to_value(p.audit_log(a["limit"].as_i64().unwrap_or(50)).map_err(fail)?)?)
        });
        // P2P signalling (plan P7.5): peers in a room swap WebRTC offers, answers and ICE candidates through the hub.
        // The hub only relays them as events (`simhub.signal.<room>`); the game itself then flows peer to peer.
        {
            let events = hub.events.clone();
            bus.register_fn(
                CommandSpec::new("simhub.signal", "SuperSim: pass a P2P connection message to peers in a room")
                    .args(args(json!({ "room": s, "from": s, "to": s, "data": json!({}) }), &["room", "from", "data"])),
                move |_c, a| {
                    let events = events.clone();
                    async move {
                        let room = text(&a, "room")?;
                        if room.is_empty() || !room.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
                            return Err(SqError::InvalidArgs { command: "simhub.signal".into(), message: "room: letters, digits, - and _".into() });
                        }
                        events.emit(format!("simhub.signal.{room}"), json!({ "from": a["from"], "to": a["to"], "data": a["data"] }));
                        Ok(json!({ "ok": true }))
                    }
                },
            );
        }
        command!("simhub.revert", "SuperSim: revert an audited change", args(json!({ "id": n }), &["id"]), true, |p, c, a| {
            p.revert(&c.caller, a["id"].as_i64().unwrap_or(-1), now()).map_err(fail)?;
            Ok(json!({ "ok": true }))
        });
    }
}
