//! File watching with debouncing. Emits `fs.changed` events on the [`EventBus`].

use std::path::{Path, PathBuf};
use std::time::Duration;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::json;

use crate::event::EventBus;

/// Keep this alive for as long as you want to watch.
pub struct WatchHandle {
    _watcher: RecommendedWatcher,
}

/// Watch `root` recursively. Changes are coalesced for `debounce` and published as
/// `fs.changed {paths: [...]}`. Paths inside `.sq/`, `.git/`, `node_modules/`, `target/` are ignored.
pub fn watch(root: &Path, events: EventBus, debounce: Duration) -> notify::Result<WatchHandle> {
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<PathBuf>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            for p in ev.paths {
                let _ = tx.send(p);
            }
        }
    })?;
    watcher.watch(root, RecursiveMode::Recursive)?;
    // notify reports absolute (often canonical) paths; strip every spelling of the root so events carry
    // workspace-relative paths even when the workspace was given relatively (`sq -w data server`).
    let mut roots = vec![root.to_path_buf()];
    if let Ok(abs) = std::path::absolute(root) {
        roots.push(abs);
    }
    if let Ok(canon) = std::fs::canonicalize(root) {
        let plain = PathBuf::from(canon.to_string_lossy().trim_start_matches(r"\\?\").to_string());
        roots.push(canon);
        roots.push(plain);
    }
    tokio::spawn(async move {
        loop {
            let Some(first) = rx.recv().await else { break };
            let mut batch = vec![first];
            let deadline = tokio::time::sleep(debounce);
            tokio::pin!(deadline);
            loop {
                tokio::select! {
                    _ = &mut deadline => break,
                    p = rx.recv() => match p { Some(p) => batch.push(p), None => break },
                }
            }
            let mut rels: Vec<String> = batch
                .into_iter()
                .filter(|p| !ignored(p))
                .map(|p| {
                    let rel = roots.iter().find_map(|r| p.strip_prefix(r).ok()).unwrap_or(&p);
                    rel.to_string_lossy().replace('\\', "/")
                })
                .collect();
            rels.sort();
            rels.dedup();
            if !rels.is_empty() {
                events.emit("fs.changed", json!({ "paths": rels }));
            }
        }
    });
    Ok(WatchHandle { _watcher: watcher })
}

fn ignored(p: &Path) -> bool {
    p.components().any(|c| {
        matches!(c.as_os_str().to_str(), Some(".sim" | ".sq" | ".git" | "node_modules" | "target" | "dist"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn emits_debounced_changes() {
        let dir = tempfile::tempdir().unwrap();
        let bus = EventBus::default();
        let mut rx = bus.subscribe();
        let _h = watch(dir.path(), bus.clone(), Duration::from_millis(100)).unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        std::fs::write(dir.path().join("a.toml"), "x=1").unwrap();
        std::fs::write(dir.path().join("b.toml"), "x=2").unwrap();
        let ev = tokio::time::timeout(Duration::from_secs(5), rx.recv()).await.expect("event").unwrap();
        assert_eq!(ev.topic, "fs.changed");
        let paths = ev.payload["paths"].as_array().unwrap();
        assert!(paths.iter().any(|p| p.as_str().unwrap() == "a.toml"), "workspace-relative: {paths:?}");
    }
}
