use serde_json::{json, Value};
use sim_server::fs::{b64_decode, b64_encode, Sandbox};
use sim_server::Hub;

async fn start() -> (String, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let hub = Hub::ephemeral(dir.path()).unwrap();
    let addr = sim_server::spawn(hub, "127.0.0.1:0".parse().unwrap()).await.unwrap();
    (format!("http://{addr}"), dir)
}

async fn call(base: &str, id: &str, args: Value) -> (u16, Value) {
    let r = reqwest::Client::new().post(format!("{base}/api/commands/{id}")).json(&args).send().await.unwrap();
    let status = r.status().as_u16();
    (status, r.json().await.unwrap())
}

#[tokio::test]
async fn roundtrip_write_read_list_rename_delete() {
    let (base, dir) = start().await;
    let (st, w) = call(&base, "sim.fs.write", json!({"path": "proj/meshes/Cube.mesh.json", "content": "{\"a\":1}"})).await;
    assert_eq!(st, 200, "{w}");
    assert_eq!(w["result"]["path"], "proj/meshes/Cube.mesh.json");
    assert!(dir.path().join("proj/meshes/Cube.mesh.json").is_file());

    let (_, r) = call(&base, "sim.fs.read", json!({"path": "proj\\meshes\\Cube.mesh.json"})).await;
    assert_eq!(r["result"]["content"], "{\"a\":1}");

    let (_, l) = call(&base, "sim.fs.list", json!({"path": "proj", "recursive": true})).await;
    let paths: Vec<&str> = l["result"]["entries"].as_array().unwrap().iter().map(|e| e["path"].as_str().unwrap()).collect();
    assert_eq!(paths, vec!["proj/meshes", "proj/meshes/Cube.mesh.json"]);

    let (st, _) = call(&base, "sim.fs.rename", json!({"from": "proj/meshes/Cube.mesh.json", "to": "proj/meshes/Box.mesh.json"})).await;
    assert_eq!(st, 200);
    let (_, s) = call(&base, "sim.fs.stat", json!({"path": "proj/meshes/Cube.mesh.json"})).await;
    assert_eq!(s["result"]["exists"], false);
    let (_, s) = call(&base, "sim.fs.stat", json!({"path": "proj/meshes/Box.mesh.json"})).await;
    assert_eq!(s["result"]["exists"], true);
    assert_eq!(s["result"]["size"], 7);

    let (st, _) = call(&base, "sim.fs.mkdir", json!({"path": "proj/empty/deeper"})).await;
    assert_eq!(st, 200);
    let (st, _) = call(&base, "sim.fs.delete", json!({"path": "proj"})).await;
    assert_eq!(st, 400, "non-empty folder needs recursive");
    let (st, _) = call(&base, "sim.fs.delete", json!({"path": "proj", "recursive": true})).await;
    assert_eq!(st, 200);
    assert!(!dir.path().join("proj").exists());
    let (st, _) = call(&base, "sim.fs.read", json!({"path": "proj/nope.json"})).await;
    assert_eq!(st, 404);
}

#[tokio::test]
async fn path_traversal_and_internal_state_rejected() {
    let (base, dir) = start().await;
    std::fs::create_dir_all(dir.path().join(".sq")).unwrap();
    std::fs::write(dir.path().join(".sq").join("secret.txt"), "x").unwrap();
    for bad in ["../evil.txt", "a/../../evil.txt", "/etc/passwd", "C:/Windows/win.ini", "C:\\evil.txt", ".sq/secret.txt", "a/.git/config", "..\\evil.txt"] {
        let (st, body) = call(&base, "sim.fs.write", json!({"path": bad, "content": "x"})).await;
        assert_eq!(st, 400, "write {bad} -> {body}");
        let (st, _) = call(&base, "sim.fs.read", json!({"path": bad})).await;
        assert_eq!(st, 400, "read {bad}");
    }
    let (st, _) = call(&base, "sim.fs.rename", json!({"from": "x", "to": "../x"})).await;
    assert_eq!(st, 400);
    let (st, _) = call(&base, "sim.fs.delete", json!({"path": "", "recursive": true})).await;
    assert_eq!(st, 400, "root cannot be deleted");
    assert!(!dir.path().parent().unwrap().join("evil.txt").exists());
    // listings never show hub internals
    let (_, l) = call(&base, "sim.fs.list", json!({"path": ""})).await;
    assert!(l["result"]["entries"].as_array().unwrap().iter().all(|e| e["name"] != ".sq"));
}

#[test]
fn symlink_escape_rejected() {
    let ws = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    std::fs::write(outside.path().join("secret.txt"), "s").unwrap();
    let link = ws.path().join("link");
    #[cfg(unix)]
    let made = std::os::unix::fs::symlink(outside.path(), &link).is_ok();
    #[cfg(windows)]
    let made = std::os::windows::fs::symlink_dir(outside.path(), &link).is_ok();
    if !made {
        eprintln!("symlinks not permitted here â€” skipping");
        return;
    }
    let sb = Sandbox::new(ws.path());
    assert!(sb.resolve("link/secret.txt").is_err());
    assert!(sb.resolve("link/new.txt").is_err());
    assert!(sim_server::fs::write(&sb, "link/new.txt", "x", false).is_err());
    assert!(!outside.path().join("new.txt").exists());
}

#[tokio::test]
async fn sync_and_snapshot() {
    let (base, dir) = start().await;
    let (st, r) = call(&base, "sim.fs.sync", json!({"root": "supersim/main", "write": [
        {"path": "meshes/Cube.mesh.json", "content": "{}"},
        {"path": "scripts/meshes/Cube.mesh.js", "content": "// hi"},
        {"path": "scenes/Main.scene.json", "content": "{}"}
    ]})).await;
    assert_eq!(st, 200, "{r}");
    assert_eq!(r["result"]["written"].as_array().unwrap().len(), 3);
    let (_, snap) = call(&base, "sim.fs.snapshot", json!({"path": "supersim/main"})).await;
    let files = snap["result"]["files"].as_array().unwrap();
    assert_eq!(files.len(), 3);
    assert!(files.iter().any(|f| f["path"] == "supersim/main/scripts/meshes/Cube.mesh.js" && f["content"] == "// hi"));

    // delete + tidy empty folders; traversal inside sync rejected before anything is written
    let (st, _) = call(&base, "sim.fs.sync", json!({"root": "supersim/main", "write": [{"path": "ok.json", "content": "1"}], "delete": ["../../escape"]})).await;
    assert_eq!(st, 400);
    assert!(!dir.path().join("supersim/main/ok.json").exists(), "validated up-front");
    let (st, r) = call(&base, "sim.fs.sync", json!({"root": "supersim/main", "delete": ["scripts/meshes/Cube.mesh.js"]})).await;
    assert_eq!(st, 200);
    assert_eq!(r["result"]["deleted"][0], "supersim/main/scripts/meshes/Cube.mesh.js");
    assert!(!dir.path().join("supersim/main/scripts").exists(), "empty folders tidied");
    let (_, snap) = call(&base, "sim.fs.snapshot", json!({"path": "nothing/here"})).await;
    assert_eq!(snap["result"]["exists"], false);
}

#[tokio::test]
async fn binary_via_base64() {
    let (base, _d) = start().await;
    let bytes: Vec<u8> = (0..=255u8).collect();
    let (st, _) = call(&base, "sim.fs.write", json!({"path": "bin/all.bin", "content": b64_encode(&bytes), "encoding": "base64"})).await;
    assert_eq!(st, 200);
    let (st, _) = call(&base, "sim.fs.read", json!({"path": "bin/all.bin"})).await;
    assert_eq!(st, 400, "binary needs base64");
    let (_, r) = call(&base, "sim.fs.read", json!({"path": "bin/all.bin", "encoding": "base64"})).await;
    assert_eq!(b64_decode(r["result"]["content"].as_str().unwrap()).unwrap(), bytes);
    assert_eq!(b64_encode(b"hi"), "aGk=");
}

#[tokio::test]
async fn sys_stats_reports_memory_and_cpu() {
    let (base, _dir) = start().await;
    let (st, a) = call(&base, "sim.sys.stats", json!({})).await;
    assert_eq!(st, 200, "{a}");
    let (_, b) = call(&base, "sim.sys.stats", json!({})).await;
    let r = &b["result"];
    assert!(r["memTotal"].as_u64().unwrap() > 0);
    assert!(r["memUsed"].as_u64().unwrap() <= r["memTotal"].as_u64().unwrap());
    let cpu = r["cpu"].as_f64().unwrap();
    assert!((0.0..=100.0 * 1024.0).contains(&cpu));
    assert!(!r["cores"].as_array().unwrap().is_empty());
}
