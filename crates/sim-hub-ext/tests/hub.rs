//! The player database through a real hub's command bus (what region servers and the GM app call).
use serde_json::json;
use sim_hub_ext::{SimModule, verify_with};

#[tokio::test]
async fn players_sign_up_log_in_and_servers_verify_them_through_the_hub() {
    let dir = tempfile::tempdir().unwrap();
    let hub = sq_server::Hub::ephemeral(dir.path()).unwrap();
    hub.add_module(&SimModule);
    let call = |id: &'static str, args: serde_json::Value| {
        let bus = hub.bus.clone();
        async move { bus.invoke(id, args, "test").await }
    };
    let account = call("simhub.account.create", json!({ "name": "Ana", "password": "correct horse" })).await.unwrap();
    let account = account["account"].as_str().unwrap().to_string();
    call("simhub.role", json!({ "account": account, "role": "builder", "on": true })).await.unwrap();
    let session = call("simhub.login", json!({ "name": "Ana", "password": "correct horse" })).await.unwrap();
    let key = call("simhub.publicKey", json!({})).await.unwrap();
    let claims = verify_with(key.as_str().unwrap(), session["token"].as_str().unwrap(), 0).unwrap();
    assert_eq!(claims.roles, vec!["builder"]);

    call("simhub.item", json!({ "account": account, "item": "stone", "count": 12 })).await.unwrap();
    let audit = call("simhub.audit", json!({ "limit": 5 })).await.unwrap();
    assert_eq!(audit[0]["action"], "inventory.add");
    assert_eq!(audit[0]["actor"], "test");
    call("simhub.revert", json!({ "id": audit[0]["id"] })).await.unwrap();
    assert_eq!(call("simhub.inventory", json!({ "account": account })).await.unwrap(), json!([]));
    assert!(call("simhub.login", json!({ "name": "Ana", "password": "wrong" })).await.is_err());
}

#[tokio::test]
async fn peers_signal_each_other_through_room_events() {
    let dir = tempfile::tempdir().unwrap();
    let hub = sq_server::Hub::ephemeral(dir.path()).unwrap();
    hub.add_module(&SimModule);
    let mut events = hub.events.subscribe();
    let offer = json!({ "room": "glade-1", "from": "ana", "to": "tom", "data": { "type": "offer", "sdp": "v=0" } });
    hub.bus.invoke("simhub.signal", offer, "test").await.unwrap();
    let event = events.recv().await.unwrap();
    assert_eq!(event.topic, "simhub.signal.glade-1");
    assert_eq!(event.payload["to"], "tom");
    assert_eq!(event.payload["data"]["type"], "offer");
    let bad = json!({ "room": "../x", "from": "a", "data": {} });
    assert!(hub.bus.invoke("simhub.signal", bad, "test").await.is_err());
}
