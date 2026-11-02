//! `sim.fs.*` â€” sandboxed file access to the hub workspace folder.
//!
//! Every path is **relative to the workspace root** and uses `/` separators. The sandbox rejects
//! absolute paths, drive letters, `..`, and the hub's internal folders (`.sq`, `.git`), and resolves
//! symlinks (canonicalising the nearest existing ancestor) so nothing can escape the root.
//!
//! Commands: `sim.fs.list`, `sim.fs.read`, `sim.fs.write`, `sim.fs.delete`, `sim.fs.rename`, `sim.fs.mkdir`,
//! `sim.fs.stat`, `sim.fs.sync` (batch write + delete, validated up-front) and `sim.fs.snapshot`
//! (read every text file under a folder in one call â€” used to load a project).

use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde_json::{json, Value};
use sim_core::{CommandBus, CommandSpec, SqError, SqResult};

/// Max bytes returned by `sim.fs.read` / accepted by `sim.fs.write`.
pub const MAX_FILE_BYTES: u64 = 8 * 1024 * 1024;
/// Folders never listed, read or written through the API.
const HIDDEN: &[&str] = &[".sq", ".git"];
/// Folders skipped by listings / snapshots (still addressable directly except HIDDEN).
const SKIP: &[&str] = &[".sq", ".git", "node_modules", "target"];

fn bad(msg: impl Into<String>) -> SqError {
    SqError::InvalidArgs { command: "sq.fs".into(), message: msg.into() }
}

/// A workspace-rooted sandbox.
#[derive(Clone, Debug)]
pub struct Sandbox {
    root: PathBuf,
}

impl Sandbox {
    pub fn new(root: impl AsRef<Path>) -> Self {
        let r = root.as_ref();
        let _ = std::fs::create_dir_all(r);
        Self { root: std::fs::canonicalize(r).unwrap_or_else(|_| r.to_path_buf()) }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Normalise a client path to `a/b/c` (empty string = the root). Rejects anything unsafe.
    pub fn normalize(&self, p: &str) -> SqResult<String> {
        let p = p.trim().replace('\\', "/");
        if p.starts_with('/') || p.contains(':') || p.contains('\0') {
            return Err(bad(format!("path must be relative to the workspace: {p:?}")));
        }
        let mut parts: Vec<&str> = vec![];
        for seg in p.split('/') {
            match seg {
                "" | "." => continue,
                ".." => return Err(bad(format!("`..` is not allowed: {p:?}"))),
                s if HIDDEN.iter().any(|h| h.eq_ignore_ascii_case(s)) => return Err(bad(format!("`{s}` is internal hub state: {p:?}"))),
                s => parts.push(s),
            }
        }
        Ok(parts.join("/"))
    }

    /// Resolve to an absolute path inside the root (follows symlinks of existing ancestors).
    pub fn resolve(&self, p: &str) -> SqResult<PathBuf> {
        let rel = self.normalize(p)?;
        let full = if rel.is_empty() { self.root.clone() } else { self.root.join(&rel) };
        // Canonicalise the deepest existing ancestor and check it is still under the root.
        let mut probe = full.clone();
        let mut tail: Vec<std::ffi::OsString> = vec![];
        loop {
            if probe.exists() || probe.symlink_metadata().is_ok() {
                let canon = std::fs::canonicalize(&probe).map_err(|e| bad(format!("cannot resolve {rel:?}: {e}")))?;
                if !canon.starts_with(&self.root) {
                    return Err(bad(format!("path escapes the workspace: {rel:?}")));
                }
                let mut out = canon;
                for t in tail.iter().rev() {
                    out.push(t);
                }
                return Ok(out);
            }
            match (probe.file_name().map(|s| s.to_os_string()), probe.parent()) {
                (Some(name), Some(parent)) => {
                    tail.push(name);
                    probe = parent.to_path_buf();
                }
                _ => return Err(bad(format!("cannot resolve {rel:?}"))),
            }
        }
    }

    /// Workspace-relative `/` path of an absolute path inside the root.
    pub fn relative(&self, abs: &Path) -> String {
        abs.strip_prefix(&self.root).unwrap_or(abs).components().filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().to_string()),
            _ => None,
        }).collect::<Vec<_>>().join("/")
    }
}

fn mtime_ms(m: &std::fs::Metadata) -> u64 {
    m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn entry_json(sb: &Sandbox, abs: &Path, m: &std::fs::Metadata) -> Value {
    let path = sb.relative(abs);
    let name = path.rsplit('/').next().unwrap_or("").to_string();
    json!({"path": path, "name": name, "dir": m.is_dir(), "size": if m.is_dir() { 0 } else { m.len() }, "modified": mtime_ms(m)})
}

fn skip_name(name: &str) -> bool {
    SKIP.iter().any(|s| s.eq_ignore_ascii_case(name))
}

/// List a folder. `recursive` walks sub-folders (skipping internal/build folders), capped at `limit`.
pub fn list(sb: &Sandbox, path: &str, recursive: bool, limit: usize) -> SqResult<Value> {
    let dir = sb.resolve(path)?;
    if !dir.is_dir() {
        return Err(SqError::NotFound(format!("folder {:?}", sb.normalize(path)?)));
    }
    let mut out = vec![];
    let mut stack = vec![dir.clone()];
    let mut truncated = false;
    while let Some(d) = stack.pop() {
        let mut items: Vec<_> = std::fs::read_dir(&d)?.flatten().collect();
        items.sort_by_key(|e| e.file_name());
        for e in items {
            let name = e.file_name().to_string_lossy().to_string();
            if skip_name(&name) {
                continue;
            }
            let p = e.path();
            // never follow links out of the sandbox
            let Ok(canon) = std::fs::canonicalize(&p) else { continue };
            if !canon.starts_with(sb.root()) {
                continue;
            }
            let Ok(m) = std::fs::metadata(&p) else { continue };
            if out.len() >= limit {
                truncated = true;
                break;
            }
            out.push(entry_json(sb, &p, &m));
            if recursive && m.is_dir() && !e.file_type().map(|t| t.is_symlink()).unwrap_or(false) {
                stack.push(p);
            }
        }
    }
    out.sort_by(|a, b| {
        let (ad, bd) = (a["dir"].as_bool().unwrap_or(false), b["dir"].as_bool().unwrap_or(false));
        bd.cmp(&ad).then_with(|| a["path"].as_str().unwrap_or("").to_lowercase().cmp(&b["path"].as_str().unwrap_or("").to_lowercase()))
    });
    Ok(json!({"path": sb.relative(&dir), "entries": out, "truncated": truncated}))
}

pub fn stat(sb: &Sandbox, path: &str) -> SqResult<Value> {
    let p = sb.resolve(path)?;
    match std::fs::metadata(&p) {
        Ok(m) => {
            let mut v = entry_json(sb, &p, &m);
            v["exists"] = json!(true);
            Ok(v)
        }
        Err(_) => Ok(json!({"path": sb.normalize(path)?, "exists": false})),
    }
}

pub fn read(sb: &Sandbox, path: &str, base64: bool) -> SqResult<Value> {
    let p = sb.resolve(path)?;
    let m = std::fs::metadata(&p).map_err(|_| SqError::NotFound(format!("file {:?}", sb.normalize(path).unwrap_or_default())))?;
    if m.is_dir() {
        return Err(bad("is a folder â€” use sq.fs.list"));
    }
    if m.len() > MAX_FILE_BYTES {
        return Err(bad(format!("file is {} bytes; the limit is {MAX_FILE_BYTES}", m.len())));
    }
    let bytes = std::fs::read(&p)?;
    let (content, encoding) = if base64 {
        (b64_encode(&bytes), "base64")
    } else {
        match String::from_utf8(bytes) {
            Ok(s) => (s, "utf8"),
            Err(_) => return Err(bad("binary file â€” read with {\"encoding\": \"base64\"}")),
        }
    };
    Ok(json!({"path": sb.relative(&p), "content": content, "encoding": encoding, "size": m.len(), "modified": mtime_ms(&m)}))
}

pub fn write(sb: &Sandbox, path: &str, content: &str, base64: bool) -> SqResult<Value> {
    let rel = sb.normalize(path)?;
    if rel.is_empty() {
        return Err(bad("cannot write the workspace root"));
    }
    let p = sb.resolve(&rel)?;
    if p.is_dir() {
        return Err(bad(format!("{rel:?} is a folder")));
    }
    let bytes = if base64 { b64_decode(content).ok_or_else(|| bad("invalid base64"))? } else { content.as_bytes().to_vec() };
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err(bad(format!("content is {} bytes; the limit is {MAX_FILE_BYTES}", bytes.len())));
    }
    if let Some(parent) = p.parent() {
        std::fs::create_dir_all(parent)?;
    }
    // write-then-rename so editors watching the file never see a half-written document
    let tmp = p.with_extension(format!("{}.sqtmp", p.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_default()));
    std::fs::write(&tmp, &bytes)?;
    if let Err(e) = std::fs::rename(&tmp, &p) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e.into());
    }
    stat(sb, &rel)
}

pub fn delete(sb: &Sandbox, path: &str, recursive: bool) -> SqResult<Value> {
    let rel = sb.normalize(path)?;
    if rel.is_empty() {
        return Err(bad("cannot delete the workspace root"));
    }
    let p = sb.resolve(&rel)?;
    let m = std::fs::symlink_metadata(&p).map_err(|_| SqError::NotFound(format!("{rel:?}")))?;
    if m.is_dir() {
        if recursive {
            std::fs::remove_dir_all(&p)?;
        } else {
            std::fs::remove_dir(&p).map_err(|e| bad(format!("folder not empty (pass recursive: true): {e}")))?;
        }
    } else {
        std::fs::remove_file(&p)?;
    }
    Ok(json!({"ok": true, "path": rel}))
}

pub fn rename(sb: &Sandbox, from: &str, to: &str, overwrite: bool) -> SqResult<Value> {
    let (rf, rt) = (sb.normalize(from)?, sb.normalize(to)?);
    if rf.is_empty() || rt.is_empty() {
        return Err(bad("cannot rename the workspace root"));
    }
    let (pf, pt) = (sb.resolve(&rf)?, sb.resolve(&rt)?);
    if !pf.exists() {
        return Err(SqError::NotFound(format!("{rf:?}")));
    }
    if pt.exists() && !overwrite && !rf.eq_ignore_ascii_case(&rt) {
        return Err(bad(format!("{rt:?} already exists")));
    }
    if pt.starts_with(&pf) && pt != pf {
        return Err(bad("cannot move a folder into itself"));
    }
    if let Some(parent) = pt.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::rename(&pf, &pt)?;
    stat(sb, &rt)
}

pub fn mkdir(sb: &Sandbox, path: &str) -> SqResult<Value> {
    let rel = sb.normalize(path)?;
    let p = sb.resolve(&rel)?;
    std::fs::create_dir_all(&p)?;
    stat(sb, &rel)
}

fn join_rel(base: &str, p: &str) -> String {
    if base.is_empty() { p.to_string() } else { format!("{base}/{p}") }
}

/// Batch: validate every path first, then write and delete. Paths are relative to `root`.
pub fn sync(sb: &Sandbox, root: &str, writes: &[(String, String)], deletes: &[String]) -> SqResult<Value> {
    let base = sb.normalize(root)?;
    let mut w = vec![];
    for (p, c) in writes {
        let rel = sb.normalize(&join_rel(&base, &sb.normalize(p)?))?;
        sb.resolve(&rel)?;
        w.push((rel, c));
    }
    let mut d = vec![];
    for p in deletes {
        let rel = sb.normalize(&join_rel(&base, &sb.normalize(p)?))?;
        if rel == base {
            return Err(bad("cannot delete the sync root"));
        }
        sb.resolve(&rel)?;
        d.push(rel);
    }
    let mut written = vec![];
    for (rel, c) in w {
        write(sb, &rel, c, false)?;
        written.push(rel);
    }
    let mut deleted = vec![];
    for rel in d {
        if sb.resolve(&rel)?.is_file() {
            delete(sb, &rel, false)?;
            deleted.push(rel.clone());
            // tidy now-empty parent folders up to the sync root
            let mut cur = rel.rsplit_once('/').map(|(a, _)| a.to_string());
            while let Some(dir) = cur {
                if dir.len() <= base.len() || !dir.starts_with(&base) {
                    break;
                }
                let abs = sb.resolve(&dir)?;
                if std::fs::read_dir(&abs).map(|mut r| r.next().is_none()).unwrap_or(false) {
                    let _ = std::fs::remove_dir(&abs);
                } else {
                    break;
                }
                cur = dir.rsplit_once('/').map(|(a, _)| a.to_string());
            }
        }
    }
    Ok(json!({"root": base, "written": written, "deleted": deleted}))
}

/// Every UTF-8 file under `path` (recursive), with workspace-relative paths.
pub fn snapshot(sb: &Sandbox, path: &str, max_files: usize, max_bytes: u64) -> SqResult<Value> {
    let p = sb.resolve(path)?;
    if !p.exists() {
        return Ok(json!({"path": sb.normalize(path)?, "exists": false, "files": [], "skipped": []}));
    }
    let listing = list(sb, path, true, max_files)?;
    let mut files = vec![];
    let mut skipped = vec![];
    let mut total = 0u64;
    for e in listing["entries"].as_array().into_iter().flatten() {
        if e["dir"].as_bool().unwrap_or(false) {
            continue;
        }
        let rel = e["path"].as_str().unwrap_or("");
        let size = e["size"].as_u64().unwrap_or(0);
        if size > MAX_FILE_BYTES || total + size > max_bytes {
            skipped.push(json!({"path": rel, "reason": "too large"}));
            continue;
        }
        match read(sb, rel, false) {
            Ok(v) => {
                total += size;
                files.push(json!({"path": rel, "content": v["content"], "size": size, "modified": v["modified"]}));
            }
            Err(_) => skipped.push(json!({"path": rel, "reason": "binary"})),
        }
    }
    Ok(json!({"path": sb.normalize(path)?, "exists": true, "files": files, "skipped": skipped, "truncated": listing["truncated"]}))
}

// ------------------------------------------------------------------ base64 (tiny, std-only)

const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

pub fn b64_encode(b: &[u8]) -> String {
    let mut s = String::with_capacity(b.len().div_ceil(3) * 4);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= c.len() {
                s.push(B64[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                s.push('=');
            }
        }
    }
    s
}

pub fn b64_decode(s: &str) -> Option<Vec<u8>> {
    let mut out = vec![];
    let (mut buf, mut bits) = (0u32, 0u32);
    for ch in s.bytes().filter(|c| !c.is_ascii_whitespace()) {
        if ch == b'=' {
            break;
        }
        let v = B64.iter().position(|&x| x == ch)? as u32;
        buf = buf << 6 | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits & 0xff) as u8);
        }
    }
    Some(out)
}

// ------------------------------------------------------------------ command registration

fn s<'a>(a: &'a Value, k: &str) -> &'a str {
    a[k].as_str().unwrap_or("")
}

pub fn register(bus: &CommandBus, root: &Path) {
    let sb = Sandbox::new(root);
    let path_arg = |extra: Value| {
        let mut props = json!({"path": {"type": "string", "description": "Workspace-relative path ('' = root)"}});
        if let (Some(p), Some(e)) = (props.as_object_mut(), extra.as_object()) {
            p.extend(e.clone());
        }
        json!({"type": "object", "properties": props, "required": ["path"]})
    };

    let b = sb.clone();
    bus.register_fn(
        CommandSpec::new("sim.fs.list", "List a workspace folder").args(json!({"type": "object", "properties": {"path": {"type": "string"}, "recursive": {"type": "boolean"}, "limit": {"type": "integer"}}})),
        move |_c, a| {
            let b = b.clone();
            async move { list(&b, s(&a, "path"), a["recursive"].as_bool().unwrap_or(false), a["limit"].as_u64().unwrap_or(5000) as usize) }
        },
    );
    let b = sb.clone();
    bus.register_fn(CommandSpec::new("sim.fs.stat", "Stat a workspace path").args(path_arg(json!({}))), move |_c, a| {
        let b = b.clone();
        async move { stat(&b, s(&a, "path")) }
    });
    let b = sb.clone();
    bus.register_fn(
        CommandSpec::new("sim.fs.read", "Read a workspace file").args(path_arg(json!({"encoding": {"type": "string", "enum": ["utf8", "base64"]}}))),
        move |_c, a| {
            let b = b.clone();
            async move { read(&b, s(&a, "path"), s(&a, "encoding") == "base64") }
        },
    );
    let b = sb.clone();
    bus.register_fn(
        CommandSpec::new("sim.fs.write", "Write a workspace file").mutating().args(json!({"type": "object", "properties": {"path": {"type": "string"}, "content": {"type": "string"}, "encoding": {"type": "string", "enum": ["utf8", "base64"]}}, "required": ["path", "content"]})),
        move |_c, a| {
            let b = b.clone();
            async move { write(&b, s(&a, "path"), s(&a, "content"), s(&a, "encoding") == "base64") }
        },
    );
    let b = sb.clone();
    bus.register_fn(
        CommandSpec::new("sim.fs.delete", "Delete a workspace file or folder").mutating().args(path_arg(json!({"recursive": {"type": "boolean"}}))),
        move |_c, a| {
            let b = b.clone();
            async move { delete(&b, s(&a, "path"), a["recursive"].as_bool().unwrap_or(false)) }
        },
    );
    let b = sb.clone();
    bus.register_fn(
        CommandSpec::new("sim.fs.rename", "Rename / move a workspace path").mutating().args(json!({"type": "object", "properties": {"from": {"type": "string"}, "to": {"type": "string"}, "overwrite": {"type": "boolean"}}, "required": ["from", "to"]})),
        move |_c, a| {
            let b = b.clone();
            async move { rename(&b, s(&a, "from"), s(&a, "to"), a["overwrite"].as_bool().unwrap_or(false)) }
        },
    );
    let b = sb.clone();
    bus.register_fn(CommandSpec::new("sim.fs.mkdir", "Create a workspace folder").mutating().args(path_arg(json!({}))), move |_c, a| {
        let b = b.clone();
        async move { mkdir(&b, s(&a, "path")) }
    });
    let b = sb.clone();
    bus.register_fn(
        CommandSpec::new("sim.fs.sync", "Batch write + delete files under a folder")
            .describe("Validates every path first, then writes `write[]` and deletes `delete[]` (paths relative to `root`). Used by apps to save a project as real files.")
            .mutating()
            .args(json!({"type": "object", "properties": {
                "root": {"type": "string"},
                "write": {"type": "array", "items": {"type": "object", "properties": {"path": {"type": "string"}, "content": {"type": "string"}}, "required": ["path", "content"]}},
                "delete": {"type": "array", "items": {"type": "string"}}
            }})),
        move |_c, a| {
            let b = b.clone();
            async move {
                let writes: Vec<(String, String)> = a["write"].as_array().into_iter().flatten().map(|f| (s(f, "path").to_string(), s(f, "content").to_string())).collect();
                let deletes: Vec<String> = a["delete"].as_array().into_iter().flatten().filter_map(|p| p.as_str().map(String::from)).collect();
                sync(&b, s(&a, "root"), &writes, &deletes)
            }
        },
    );
    let b = sb.clone();
    bus.register_fn(
        CommandSpec::new("sim.fs.snapshot", "Read every text file under a folder").args(path_arg(json!({"max_files": {"type": "integer"}, "max_bytes": {"type": "integer"}}))),
        move |_c, a| {
            let b = b.clone();
            async move { snapshot(&b, s(&a, "path"), a["max_files"].as_u64().unwrap_or(5000) as usize, a["max_bytes"].as_u64().unwrap_or(64 * 1024 * 1024)) }
        },
    );
    let b = sb.clone();
    bus.register_fn(CommandSpec::new("sim.fs.info", "Workspace file-system info"), move |_c, _a| {
        let b = b.clone();
        async move {
            let host = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_default();
            Ok(json!({"root": b.root().display().to_string().trim_start_matches(r"\\?\"), "host": host, "os": std::env::consts::OS, "max_file_bytes": MAX_FILE_BYTES}))
        }
    });
}
