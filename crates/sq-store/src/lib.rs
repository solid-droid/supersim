//! `sq-store` — the hub's local store (SQLite, bundled, zero setup).
//!
//! Tables:
//! * `kv` – namespaced key/value JSON.
//! * `runs` / `artifacts` – SuperHoop run log and typed artifacts (proposal, bid, wager, verdict…).
//! * `facts` – the bitemporal chronicle (`sq-chronicle` model): subject–predicate–object with
//!   `valid_from/valid_to` (world time) and `recorded_at` (system time) plus provenance.
//!   Facts are never deleted, only invalidated, so "as-of" queries work.
//! * `docs` + `docs_fts` – generic full-text index (FTS5) used by notes, scraped pages, etc.

use std::path::Path;
use std::sync::Arc;

use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone)]
pub struct Store {
    conn: Arc<Mutex<Connection>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Run {
    pub id: String,
    pub composition: String,
    pub status: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub summary: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Artifact {
    pub id: String,
    pub run_id: String,
    /// proposal | bid | wager | panel | branch | verdict | skill | plan | page | note | metric …
    pub kind: String,
    pub status: String,
    pub author: String,
    pub parent: Option<String>,
    pub payload: Value,
    pub provenance: Value,
    pub created_at: String,
}

impl Artifact {
    pub fn new(run_id: &str, kind: &str, author: &str, payload: Value) -> Self {
        Self {
            id: sq_core::new_id(),
            run_id: run_id.into(),
            kind: kind.into(),
            status: "new".into(),
            author: author.into(),
            parent: None,
            payload,
            provenance: Value::Null,
            created_at: sq_core::now(),
        }
    }
    pub fn with_parent(mut self, parent: impl Into<String>) -> Self {
        self.parent = Some(parent.into());
        self
    }
    pub fn with_status(mut self, s: &str) -> Self {
        self.status = s.into();
        self
    }
    pub fn with_provenance(mut self, p: Value) -> Self {
        self.provenance = p;
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Fact {
    pub id: String,
    pub subject: String,
    pub predicate: String,
    pub object: Value,
    pub valid_from: String,
    pub valid_to: Option<String>,
    pub recorded_at: String,
    pub source: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DocHit {
    pub id: String,
    pub collection: String,
    pub title: String,
    pub snippet: String,
    pub meta: Value,
    pub score: f64,
}

const SCHEMA: &str = r#"
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS kv (ns TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (ns, key));
CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, composition TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, summary TEXT NOT NULL DEFAULT 'null');
CREATE TABLE IF NOT EXISTS artifacts (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, author TEXT NOT NULL, parent TEXT, payload TEXT NOT NULL, provenance TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS artifacts_run ON artifacts(run_id, created_at);
CREATE INDEX IF NOT EXISTS artifacts_kind ON artifacts(kind, status);
CREATE TABLE IF NOT EXISTS facts (id TEXT PRIMARY KEY, subject TEXT NOT NULL, predicate TEXT NOT NULL, object TEXT NOT NULL, valid_from TEXT NOT NULL, valid_to TEXT, recorded_at TEXT NOT NULL, source TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS facts_sp ON facts(subject, predicate);
CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, collection TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, meta TEXT NOT NULL, hash TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(id UNINDEXED, collection UNINDEXED, title, body, tokenize='unicode61 remove_diacritics 2');
"#;

fn j(v: &Value) -> String {
    v.to_string()
}
fn pj(s: String) -> Value {
    serde_json::from_str(&s).unwrap_or(Value::Null)
}

impl Store {
    pub fn open(path: &Path) -> anyhow::Result<Self> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(SCHEMA)?;
        Ok(Self { conn: Arc::new(Mutex::new(conn)) })
    }

    pub fn memory() -> anyhow::Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(SCHEMA)?;
        Ok(Self { conn: Arc::new(Mutex::new(conn)) })
    }

    // ---------- kv ----------
    pub fn put(&self, ns: &str, key: &str, value: &Value) -> anyhow::Result<()> {
        self.conn.lock().execute(
            "INSERT INTO kv(ns,key,value,updated_at) VALUES(?1,?2,?3,?4) ON CONFLICT(ns,key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
            params![ns, key, j(value), sq_core::now()],
        )?;
        Ok(())
    }
    pub fn get(&self, ns: &str, key: &str) -> anyhow::Result<Option<Value>> {
        Ok(self
            .conn
            .lock()
            .query_row("SELECT value FROM kv WHERE ns=?1 AND key=?2", params![ns, key], |r| r.get::<_, String>(0))
            .optional()?
            .map(pj))
    }
    pub fn list(&self, ns: &str) -> anyhow::Result<Vec<(String, Value)>> {
        let c = self.conn.lock();
        let mut st = c.prepare("SELECT key, value FROM kv WHERE ns=?1 ORDER BY key")?;
        let rows = st.query_map(params![ns], |r| Ok((r.get::<_, String>(0)?, pj(r.get::<_, String>(1)?))))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
    pub fn delete(&self, ns: &str, key: &str) -> anyhow::Result<()> {
        self.conn.lock().execute("DELETE FROM kv WHERE ns=?1 AND key=?2", params![ns, key])?;
        Ok(())
    }

    // ---------- runs ----------
    pub fn create_run(&self, composition: &str) -> anyhow::Result<Run> {
        let run = Run {
            id: sq_core::new_id(),
            composition: composition.into(),
            status: "running".into(),
            started_at: sq_core::now(),
            finished_at: None,
            summary: Value::Null,
        };
        self.conn.lock().execute(
            "INSERT INTO runs(id,composition,status,started_at,summary) VALUES(?1,?2,?3,?4,?5)",
            params![run.id, run.composition, run.status, run.started_at, "null"],
        )?;
        Ok(run)
    }
    pub fn finish_run(&self, id: &str, status: &str, summary: &Value) -> anyhow::Result<()> {
        self.conn.lock().execute(
            "UPDATE runs SET status=?2, finished_at=?3, summary=?4 WHERE id=?1",
            params![id, status, sq_core::now(), j(summary)],
        )?;
        Ok(())
    }
    pub fn run(&self, id: &str) -> anyhow::Result<Option<Run>> {
        let c = self.conn.lock();
        Ok(c.query_row("SELECT id,composition,status,started_at,finished_at,summary FROM runs WHERE id=?1", params![id], row_run)
            .optional()?)
    }
    pub fn runs(&self, limit: usize) -> anyhow::Result<Vec<Run>> {
        let c = self.conn.lock();
        let mut st = c.prepare("SELECT id,composition,status,started_at,finished_at,summary FROM runs ORDER BY started_at DESC, id DESC LIMIT ?1")?;
        let rows = st.query_map(params![limit as i64], row_run)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    // ---------- artifacts ----------
    pub fn add_artifact(&self, a: &Artifact) -> anyhow::Result<()> {
        self.conn.lock().execute(
            "INSERT INTO artifacts(id,run_id,kind,status,author,parent,payload,provenance,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![a.id, a.run_id, a.kind, a.status, a.author, a.parent, j(&a.payload), j(&a.provenance), a.created_at],
        )?;
        Ok(())
    }
    pub fn set_artifact_status(&self, id: &str, status: &str) -> anyhow::Result<bool> {
        Ok(self.conn.lock().execute("UPDATE artifacts SET status=?2 WHERE id=?1", params![id, status])? > 0)
    }
    pub fn artifact(&self, id: &str) -> anyhow::Result<Option<Artifact>> {
        let c = self.conn.lock();
        Ok(c.query_row(&format!("{ART_SELECT} WHERE id=?1"), params![id], row_artifact).optional()?)
    }
    pub fn artifacts_for_run(&self, run_id: &str) -> anyhow::Result<Vec<Artifact>> {
        let c = self.conn.lock();
        let mut st = c.prepare(&format!("{ART_SELECT} WHERE run_id=?1 ORDER BY created_at, id"))?;
        let rows = st.query_map(params![run_id], row_artifact)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
    /// Inbox query: artifacts of given kinds with a given status (e.g. Tray shows `status = "pending"`).
    pub fn artifacts_by_status(&self, status: &str, limit: usize) -> anyhow::Result<Vec<Artifact>> {
        let c = self.conn.lock();
        let mut st = c.prepare(&format!("{ART_SELECT} WHERE status=?1 ORDER BY created_at DESC LIMIT ?2"))?;
        let rows = st.query_map(params![status, limit as i64], row_artifact)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    // ---------- chronicle facts ----------
    /// Assert a fact. Any currently-valid fact with the same subject+predicate is invalidated
    /// (valid_to = new valid_from) unless `multi` is true.
    pub fn assert_fact(&self, subject: &str, predicate: &str, object: Value, valid_from: Option<&str>, source: Value, multi: bool) -> anyhow::Result<Fact> {
        let now = sq_core::now();
        let from = valid_from.unwrap_or(&now).to_string();
        let c = self.conn.lock();
        if !multi {
            c.execute(
                "UPDATE facts SET valid_to=?3 WHERE subject=?1 AND predicate=?2 AND valid_to IS NULL",
                params![subject, predicate, from],
            )?;
        }
        let f = Fact {
            id: sq_core::new_id(),
            subject: subject.into(),
            predicate: predicate.into(),
            object,
            valid_from: from,
            valid_to: None,
            recorded_at: now,
            source,
        };
        c.execute(
            "INSERT INTO facts(id,subject,predicate,object,valid_from,valid_to,recorded_at,source) VALUES(?1,?2,?3,?4,?5,NULL,?6,?7)",
            params![f.id, f.subject, f.predicate, j(&f.object), f.valid_from, f.recorded_at, j(&f.source)],
        )?;
        Ok(f)
    }
    /// Facts about a subject that were valid at `as_of` (RFC3339). `None` = now.
    pub fn facts_as_of(&self, subject: &str, as_of: Option<&str>) -> anyhow::Result<Vec<Fact>> {
        let now = sq_core::now();
        let t = as_of.unwrap_or(&now);
        let c = self.conn.lock();
        let mut st = c.prepare(
            "SELECT id,subject,predicate,object,valid_from,valid_to,recorded_at,source FROM facts
             WHERE subject=?1 AND valid_from<=?2 AND (valid_to IS NULL OR valid_to>?2) ORDER BY predicate, valid_from",
        )?;
        let rows = st.query_map(params![subject, t], row_fact)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
    pub fn fact_history(&self, subject: &str, predicate: &str) -> anyhow::Result<Vec<Fact>> {
        let c = self.conn.lock();
        let mut st = c.prepare(
            "SELECT id,subject,predicate,object,valid_from,valid_to,recorded_at,source FROM facts WHERE subject=?1 AND predicate=?2 ORDER BY valid_from",
        )?;
        let rows = st.query_map(params![subject, predicate], row_fact)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    // ---------- documents + full-text ----------
    /// Upsert a document; returns false if the content hash is unchanged (skip re-index).
    pub fn upsert_doc(&self, id: &str, collection: &str, title: &str, body: &str, meta: &Value) -> anyhow::Result<bool> {
        let hash = sq_core::content_hash(format!("{title}\n{body}\n{meta}").as_bytes());
        let c = self.conn.lock();
        let existing: Option<String> =
            c.query_row("SELECT hash FROM docs WHERE id=?1", params![id], |r| r.get(0)).optional()?;
        if existing.as_deref() == Some(hash.as_str()) {
            return Ok(false);
        }
        c.execute(
            "INSERT INTO docs(id,collection,title,body,meta,hash,updated_at) VALUES(?1,?2,?3,?4,?5,?6,?7)
             ON CONFLICT(id) DO UPDATE SET collection=excluded.collection,title=excluded.title,body=excluded.body,meta=excluded.meta,hash=excluded.hash,updated_at=excluded.updated_at",
            params![id, collection, title, body, j(meta), hash, sq_core::now()],
        )?;
        c.execute("DELETE FROM docs_fts WHERE id=?1", params![id])?;
        c.execute("INSERT INTO docs_fts(id,collection,title,body) VALUES(?1,?2,?3,?4)", params![id, collection, title, body])?;
        Ok(true)
    }
    pub fn delete_doc(&self, id: &str) -> anyhow::Result<()> {
        let c = self.conn.lock();
        c.execute("DELETE FROM docs WHERE id=?1", params![id])?;
        c.execute("DELETE FROM docs_fts WHERE id=?1", params![id])?;
        Ok(())
    }
    pub fn doc(&self, id: &str) -> anyhow::Result<Option<(String, String, Value)>> {
        let c = self.conn.lock();
        Ok(c.query_row("SELECT title, body, meta FROM docs WHERE id=?1", params![id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, pj(r.get::<_, String>(2)?)))
        })
        .optional()?)
    }
    pub fn doc_ids(&self, collection: &str) -> anyhow::Result<Vec<String>> {
        let c = self.conn.lock();
        let mut st = c.prepare("SELECT id FROM docs WHERE collection=?1 ORDER BY id")?;
        let rows = st.query_map(params![collection], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
    /// Full-text search (FTS5 syntax allowed; plain words are AND-ed). Optional collection filter.
    pub fn search(&self, query: &str, collection: Option<&str>, limit: usize) -> anyhow::Result<Vec<DocHit>> {
        let q = sanitize_fts(query);
        if q.is_empty() {
            return Ok(vec![]);
        }
        let c = self.conn.lock();
        let sql = "SELECT f.id, f.collection, f.title, snippet(docs_fts, 3, '[', ']', '…', 12), d.meta, bm25(docs_fts)
                   FROM docs_fts f JOIN docs d ON d.id = f.id
                   WHERE docs_fts MATCH ?1 AND (?2 IS NULL OR f.collection = ?2)
                   ORDER BY bm25(docs_fts) LIMIT ?3";
        let mut st = c.prepare(sql)?;
        let rows = st.query_map(params![q, collection, limit as i64], |r| {
            Ok(DocHit {
                id: r.get(0)?,
                collection: r.get(1)?,
                title: r.get(2)?,
                snippet: r.get(3)?,
                meta: pj(r.get::<_, String>(4)?),
                score: -r.get::<_, f64>(5)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

const ART_SELECT: &str = "SELECT id,run_id,kind,status,author,parent,payload,provenance,created_at FROM artifacts";

fn row_run(r: &rusqlite::Row) -> rusqlite::Result<Run> {
    Ok(Run {
        id: r.get(0)?,
        composition: r.get(1)?,
        status: r.get(2)?,
        started_at: r.get(3)?,
        finished_at: r.get(4)?,
        summary: pj(r.get::<_, String>(5)?),
    })
}
fn row_artifact(r: &rusqlite::Row) -> rusqlite::Result<Artifact> {
    Ok(Artifact {
        id: r.get(0)?,
        run_id: r.get(1)?,
        kind: r.get(2)?,
        status: r.get(3)?,
        author: r.get(4)?,
        parent: r.get(5)?,
        payload: pj(r.get::<_, String>(6)?),
        provenance: pj(r.get::<_, String>(7)?),
        created_at: r.get(8)?,
    })
}
fn row_fact(r: &rusqlite::Row) -> rusqlite::Result<Fact> {
    Ok(Fact {
        id: r.get(0)?,
        subject: r.get(1)?,
        predicate: r.get(2)?,
        object: pj(r.get::<_, String>(3)?),
        valid_from: r.get(4)?,
        valid_to: r.get(5)?,
        recorded_at: r.get(6)?,
        source: pj(r.get::<_, String>(7)?),
    })
}

/// Turn free text into a safe FTS5 query: quote each token, AND them, prefix-match the last.
fn sanitize_fts(q: &str) -> String {
    let toks: Vec<String> = q
        .split(|c: char| !c.is_alphanumeric() && c != '_' && c != '-')
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{}\"", t.replace('"', "")))
        .collect();
    match toks.split_last() {
        None => String::new(),
        Some((last, rest)) => {
            let mut parts: Vec<String> = rest.to_vec();
            parts.push(format!("{last}*"));
            parts.join(" ")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn kv_roundtrip() {
        let s = Store::memory().unwrap();
        s.put("ui", "theme", &json!("neon")).unwrap();
        assert_eq!(s.get("ui", "theme").unwrap(), Some(json!("neon")));
        s.put("ui", "theme", &json!("paper")).unwrap();
        assert_eq!(s.list("ui").unwrap(), vec![("theme".into(), json!("paper"))]);
        s.delete("ui", "theme").unwrap();
        assert_eq!(s.get("ui", "theme").unwrap(), None);
    }

    #[test]
    fn runs_and_artifacts() {
        let s = Store::memory().unwrap();
        let run = s.create_run("debate").unwrap();
        let a = Artifact::new(&run.id, "proposal", "agent:pro", json!({"text": "yes"})).with_status("pending");
        s.add_artifact(&a).unwrap();
        s.add_artifact(&Artifact::new(&run.id, "verdict", "agent:judge", json!({"winner": "pro"})).with_parent(&a.id)).unwrap();
        assert_eq!(s.artifacts_for_run(&run.id).unwrap().len(), 2);
        assert_eq!(s.artifacts_by_status("pending", 10).unwrap()[0].id, a.id);
        assert!(s.set_artifact_status(&a.id, "accepted").unwrap());
        assert!(s.artifacts_by_status("pending", 10).unwrap().is_empty());
        s.finish_run(&run.id, "done", &json!({"winner": "pro"})).unwrap();
        assert_eq!(s.run(&run.id).unwrap().unwrap().status, "done");
        assert_eq!(s.runs(5).unwrap().len(), 1);
    }

    #[test]
    fn bitemporal_facts() {
        let s = Store::memory().unwrap();
        s.assert_fact("npc.borin", "mood", json!("calm"), Some("2026-01-01T00:00:00Z"), json!({"by": "test"}), false).unwrap();
        s.assert_fact("npc.borin", "mood", json!("worried"), Some("2026-02-01T00:00:00Z"), json!({}), false).unwrap();
        let jan = s.facts_as_of("npc.borin", Some("2026-01-15T00:00:00Z")).unwrap();
        assert_eq!(jan.len(), 1);
        assert_eq!(jan[0].object, json!("calm"));
        let now = s.facts_as_of("npc.borin", None).unwrap();
        assert_eq!(now[0].object, json!("worried"));
        assert_eq!(s.fact_history("npc.borin", "mood").unwrap().len(), 2);
    }

    #[test]
    fn full_text_search() {
        let s = Store::memory().unwrap();
        assert!(s.upsert_doc("n1", "notes", "Replication", "Replication lag causes anomalies", &json!({"tags": ["db"]})).unwrap());
        assert!(!s.upsert_doc("n1", "notes", "Replication", "Replication lag causes anomalies", &json!({"tags": ["db"]})).unwrap());
        s.upsert_doc("p1", "pages", "Weather", "Sunny with clouds", &json!({})).unwrap();
        let hits = s.search("replica", None, 10).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, "n1");
        assert!(hits[0].snippet.contains('['));
        assert!(s.search("sunny", Some("notes"), 10).unwrap().is_empty());
        assert!(s.search("\"; DROP TABLE", None, 10).unwrap().is_empty());
        s.delete_doc("n1").unwrap();
        assert!(s.search("replication", None, 10).unwrap().is_empty());
    }
}
