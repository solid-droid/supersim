//! SuperSim on the hub (plan P7.1, P7.6; architecture §16.1). One SQLite file holds accounts, roles and grants,
//! the player database (titles, inventory, an append-only ledger, progress, opt-in play style), bans and an audit
//! log. Sessions are tokens signed with the hub's ed25519 key, so any region server can check them with the
//! public key alone. Every change is audited; most can be reverted from the log.
//!
//! Time is passed in (milliseconds), so tests are deterministic and the caller decides what "now" is.

use anyhow::{Result, anyhow, bail};
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use parking_lot::Mutex;
use rand_core::OsRng;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::Path;

/// Sessions last a day unless renewed.
pub const SESSION_MS: i64 = 24 * 60 * 60 * 1000;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS server_keys (id INTEGER PRIMARY KEY CHECK (id = 1), secret BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL, created INTEGER NOT NULL, last_seen INTEGER);
CREATE TABLE IF NOT EXISTS account_roles (account TEXT NOT NULL, role TEXT NOT NULL, world TEXT NOT NULL DEFAULT '', PRIMARY KEY (account, role, world));
CREATE TABLE IF NOT EXISTS grants (account TEXT NOT NULL, cap TEXT NOT NULL, expires INTEGER, PRIMARY KEY (account, cap));
CREATE TABLE IF NOT EXISTS titles (account TEXT NOT NULL, title TEXT NOT NULL, PRIMARY KEY (account, title));
CREATE TABLE IF NOT EXISTS inventory (account TEXT NOT NULL, item TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (account, item));
CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT NOT NULL, reason TEXT NOT NULL, ref TEXT NOT NULL, time INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS ledger_append_only_update BEFORE UPDATE ON ledger WHEN NEW.account NOT LIKE 'deleted:%' BEGIN SELECT RAISE(ABORT, 'the ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ledger_append_only_delete BEFORE DELETE ON ledger BEGIN SELECT RAISE(ABORT, 'the ledger is append-only'); END;
CREATE TABLE IF NOT EXISTS progress (account TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (account, key));
CREATE TABLE IF NOT EXISTS playstyle (account TEXT NOT NULL, key TEXT NOT NULL, value REAL NOT NULL, PRIMARY KEY (account, key));
CREATE TABLE IF NOT EXISTS opt_in (account TEXT PRIMARY KEY, playstyle INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bans (account TEXT PRIMARY KEY, until INTEGER NOT NULL, reason TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, time INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL, revert TEXT, reverted INTEGER NOT NULL DEFAULT 0);
";

/// What a session token says: who, which roles, until when.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Claims {
    pub account: String,
    pub name: String,
    pub roles: Vec<String>,
    pub exp: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AuditEntry {
    pub id: i64,
    pub time: i64,
    pub actor: String,
    pub action: String,
    pub target: String,
    pub detail: Value,
    pub revertible: bool,
    pub reverted: bool,
}

pub struct Players {
    db: Mutex<Connection>,
    key: SigningKey,
}

impl Players {
    /// Opens (or creates) the database; the hub's signing key is made on first use and kept in it.
    pub fn open(path: &Path) -> Result<Self> {
        Self::with(Connection::open(path)?)
    }

    pub fn in_memory() -> Result<Self> {
        Self::with(Connection::open_in_memory()?)
    }

    fn with(conn: Connection) -> Result<Self> {
        conn.execute_batch(SCHEMA)?;
        let secret: Option<Vec<u8>> = conn.query_row("SELECT secret FROM server_keys WHERE id = 1", [], |r| r.get(0)).optional()?;
        let key = match secret {
            Some(bytes) => SigningKey::from_bytes(&bytes.try_into().map_err(|_| anyhow!("bad server key"))?),
            None => {
                let key = SigningKey::generate(&mut OsRng);
                conn.execute("INSERT INTO server_keys (id, secret) VALUES (1, ?1)", params![key.to_bytes().to_vec()])?;
                key
            }
        };
        Ok(Self { db: Mutex::new(conn), key })
    }

    /// The hub's public key (base64): region servers verify session tokens with it.
    pub fn public_key(&self) -> String {
        B64.encode(self.key.verifying_key().to_bytes())
    }

    fn audit(db: &Connection, now: i64, actor: &str, action: &str, target: &str, detail: Value, revert: Option<Value>) -> Result<()> {
        db.execute(
            "INSERT INTO audit_log (time, actor, action, target, detail, revert) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![now, actor, action, target, detail.to_string(), revert.map(|r| r.to_string())],
        )?;
        Ok(())
    }

    // ------------------------------------------------------------------ accounts and sessions

    pub fn create_account(&self, name: &str, password: &str, now: i64) -> Result<String> {
        let name = name.trim();
        if name.len() < 2 || name.len() > 32 {
            bail!("a name is 2 to 32 characters");
        }
        if password.len() < 8 {
            bail!("a password is at least 8 characters");
        }
        let hash = Argon2::default()
            .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
            .map_err(|e| anyhow!("hashing failed: {e}"))?
            .to_string();
        let id = ulid::Ulid::new().to_string();
        let db = self.db.lock();
        db.execute("INSERT INTO accounts (id, name, pass_hash, created) VALUES (?1, ?2, ?3, ?4)", params![id, name, hash, now])
            .map_err(|_| anyhow!("the name \"{name}\" is taken"))?;
        Self::audit(&db, now, &id, "account.create", &id, json!({ "name": name }), None)?;
        Ok(id)
    }

    /// Checks the password and returns a signed session token.
    pub fn login(&self, name: &str, password: &str, now: i64) -> Result<(String, Claims)> {
        let db = self.db.lock();
        let row: Option<(String, String)> = db
            .query_row("SELECT id, pass_hash FROM accounts WHERE name = ?1", params![name.trim()], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        let (id, hash) = row.ok_or_else(|| anyhow!("wrong name or password"))?;
        let parsed = PasswordHash::new(&hash).map_err(|_| anyhow!("stored hash unreadable"))?;
        Argon2::default().verify_password(password.as_bytes(), &parsed).map_err(|_| anyhow!("wrong name or password"))?;
        let until: Option<i64> = db.query_row("SELECT until FROM bans WHERE account = ?1", params![id], |r| r.get(0)).optional()?;
        if let Some(until) = until.filter(|until| *until > now) {
            bail!("this account is banned until {until}");
        }
        db.execute("UPDATE accounts SET last_seen = ?1 WHERE id = ?2", params![now, id])?;
        let roles = Self::roles_in(&db, &id)?;
        let claims = Claims { account: id, name: name.trim().to_string(), roles, exp: now + SESSION_MS };
        Ok((self.sign(&claims)?, claims))
    }

    fn sign(&self, claims: &Claims) -> Result<String> {
        let payload = B64.encode(serde_json::to_vec(claims)?);
        let signature = self.key.sign(payload.as_bytes());
        Ok(format!("{payload}.{}", B64.encode(signature.to_bytes())))
    }

    /// Verifies a token with this hub's key (region servers use `verify_with` and the public key).
    pub fn verify(&self, token: &str, now: i64) -> Result<Claims> {
        verify_with(&self.public_key(), token, now)
    }

    // ------------------------------------------------------------------ roles, grants, titles, bans

    fn roles_in(db: &Connection, account: &str) -> Result<Vec<String>> {
        let mut stmt = db.prepare("SELECT role FROM account_roles WHERE account = ?1 ORDER BY role")?;
        let roles = stmt.query_map(params![account], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
        Ok(roles)
    }

    pub fn roles(&self, account: &str) -> Result<Vec<String>> {
        Self::roles_in(&self.db.lock(), account)
    }

    pub fn set_role(&self, actor: &str, account: &str, role: &str, on: bool, now: i64) -> Result<()> {
        let db = self.db.lock();
        if on {
            db.execute("INSERT OR IGNORE INTO account_roles (account, role) VALUES (?1, ?2)", params![account, role])?;
        } else {
            db.execute("DELETE FROM account_roles WHERE account = ?1 AND role = ?2", params![account, role])?;
        }
        let action = if on { "role.give" } else { "role.take" };
        Self::audit(&db, now, actor, action, account, json!({ "role": role }), Some(json!({ "kind": "role", "account": account, "role": role, "on": !on })))
    }

    /// A capability for a while (or for good with `expires` = None): an item, a quest, a GM's gift.
    pub fn grant(&self, actor: &str, account: &str, cap: &str, expires: Option<i64>, now: i64) -> Result<()> {
        let db = self.db.lock();
        db.execute("INSERT OR REPLACE INTO grants (account, cap, expires) VALUES (?1, ?2, ?3)", params![account, cap, expires])?;
        Self::audit(&db, now, actor, "grant.give", account, json!({ "cap": cap, "expires": expires }), Some(json!({ "kind": "grant", "account": account, "cap": cap })))
    }

    pub fn caps(&self, account: &str, now: i64) -> Result<Vec<String>> {
        let db = self.db.lock();
        let mut stmt = db.prepare("SELECT cap FROM grants WHERE account = ?1 AND (expires IS NULL OR expires > ?2) ORDER BY cap")?;
        let caps = stmt.query_map(params![account, now], |r| r.get(0))?.collect::<Result<Vec<String>, _>>()?;
        Ok(caps)
    }

    pub fn set_title(&self, actor: &str, account: &str, title: &str, on: bool, now: i64) -> Result<()> {
        let db = self.db.lock();
        if on {
            db.execute("INSERT OR IGNORE INTO titles (account, title) VALUES (?1, ?2)", params![account, title])?;
        } else {
            db.execute("DELETE FROM titles WHERE account = ?1 AND title = ?2", params![account, title])?;
        }
        Self::audit(&db, now, actor, if on { "title.give" } else { "title.take" }, account, json!({ "title": title }), Some(json!({ "kind": "title", "account": account, "title": title, "on": !on })))
    }

    pub fn ban(&self, actor: &str, account: &str, until: i64, reason: &str, now: i64) -> Result<()> {
        let db = self.db.lock();
        db.execute("INSERT OR REPLACE INTO bans (account, until, reason) VALUES (?1, ?2, ?3)", params![account, until, reason])?;
        Self::audit(&db, now, actor, "ban", account, json!({ "until": until, "reason": reason }), Some(json!({ "kind": "unban", "account": account })))
    }

    // ------------------------------------------------------------------ inventory, ledger, progress, play style

    /// Adds (or with a negative count, takes) items; never below zero.
    pub fn add_item(&self, actor: &str, account: &str, item: &str, count: i64, now: i64) -> Result<i64> {
        let db = self.db.lock();
        let have: i64 = db.query_row("SELECT count FROM inventory WHERE account = ?1 AND item = ?2", params![account, item], |r| r.get(0)).optional()?.unwrap_or(0);
        if have + count < 0 {
            bail!("only {have} {item} to take");
        }
        db.execute("INSERT OR REPLACE INTO inventory (account, item, count) VALUES (?1, ?2, ?3)", params![account, item, have + count])?;
        Self::audit(&db, now, actor, "inventory.add", account, json!({ "item": item, "count": count }), Some(json!({ "kind": "item", "account": account, "item": item, "count": -count })))?;
        Ok(have + count)
    }

    pub fn inventory(&self, account: &str) -> Result<Vec<(String, i64)>> {
        let db = self.db.lock();
        let mut stmt = db.prepare("SELECT item, count FROM inventory WHERE account = ?1 AND count > 0 ORDER BY item")?;
        let items = stmt.query_map(params![account], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<Vec<_>, _>>()?;
        Ok(items)
    }

    /// Appends to the ledger (it's never edited: a mistake is fixed by a new, opposite line).
    pub fn ledger_append(&self, actor: &str, account: &str, amount: i64, currency: &str, reason: &str, reference: &str, now: i64) -> Result<i64> {
        let db = self.db.lock();
        db.execute(
            "INSERT INTO ledger (account, amount, currency, reason, ref, time) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![account, amount, currency, reason, reference, now],
        )?;
        let id = db.last_insert_rowid();
        Self::audit(&db, now, actor, "ledger.append", account, json!({ "amount": amount, "currency": currency, "reason": reason, "ref": reference }), Some(json!({ "kind": "ledger", "account": account, "amount": -amount, "currency": currency, "ref": id })))?;
        Ok(id)
    }

    pub fn balance(&self, account: &str, currency: &str) -> Result<i64> {
        Ok(self.db.lock().query_row("SELECT COALESCE(SUM(amount), 0) FROM ledger WHERE account = ?1 AND currency = ?2", params![account, currency], |r| r.get(0))?)
    }

    pub fn set_progress(&self, account: &str, key: &str, value: &Value) -> Result<()> {
        self.db.lock().execute("INSERT OR REPLACE INTO progress (account, key, value) VALUES (?1, ?2, ?3)", params![account, key, value.to_string()])?;
        Ok(())
    }

    /// Play style is only kept for players who opted in.
    pub fn set_opt_in(&self, account: &str, playstyle: bool) -> Result<()> {
        let db = self.db.lock();
        db.execute("INSERT OR REPLACE INTO opt_in (account, playstyle) VALUES (?1, ?2)", params![account, playstyle as i64])?;
        if !playstyle {
            db.execute("DELETE FROM playstyle WHERE account = ?1", params![account])?;
        }
        Ok(())
    }

    pub fn record_playstyle(&self, account: &str, key: &str, value: f64) -> Result<bool> {
        let db = self.db.lock();
        let opted: i64 = db.query_row("SELECT playstyle FROM opt_in WHERE account = ?1", params![account], |r| r.get(0)).optional()?.unwrap_or(0);
        if opted == 0 {
            return Ok(false);
        }
        db.execute("INSERT OR REPLACE INTO playstyle (account, key, value) VALUES (?1, ?2, ?3)", params![account, key, value])?;
        Ok(true)
    }

    // ------------------------------------------------------------------ export, delete, audit

    /// Everything kept about a player, as one document (their right to see it).
    pub fn export(&self, account: &str) -> Result<Value> {
        let db = self.db.lock();
        let rows = |sql: &str| -> Result<Vec<Value>> {
            let mut stmt = db.prepare(sql)?;
            let names: Vec<String> = stmt.column_names().iter().map(|n| n.to_string()).collect();
            let found = stmt
                .query_map(params![account], |row| {
                    let mut object = serde_json::Map::new();
                    for (i, name) in names.iter().enumerate() {
                        let value: rusqlite::types::Value = row.get(i)?;
                        let value = match value {
                            rusqlite::types::Value::Null => Value::Null,
                            rusqlite::types::Value::Integer(n) => json!(n),
                            rusqlite::types::Value::Real(n) => json!(n),
                            rusqlite::types::Value::Text(s) => json!(s),
                            rusqlite::types::Value::Blob(_) => json!("(binary)"),
                        };
                        object.insert(name.clone(), value);
                    }
                    Ok(Value::Object(object))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(found)
        };
        Ok(json!({
            "account": rows("SELECT id, name, created, last_seen FROM accounts WHERE id = ?1")?,
            "roles": rows("SELECT role, world FROM account_roles WHERE account = ?1")?,
            "grants": rows("SELECT cap, expires FROM grants WHERE account = ?1")?,
            "titles": rows("SELECT title FROM titles WHERE account = ?1")?,
            "inventory": rows("SELECT item, count FROM inventory WHERE account = ?1")?,
            "ledger": rows("SELECT amount, currency, reason, ref, time FROM ledger WHERE account = ?1 ORDER BY id")?,
            "progress": rows("SELECT key, value FROM progress WHERE account = ?1")?,
            "playstyle": rows("SELECT key, value FROM playstyle WHERE account = ?1")?,
            "bans": rows("SELECT until, reason FROM bans WHERE account = ?1")?,
        }))
    }

    /// Deletes a player's personal data. Ledger lines stay (totals must reconcile) but no longer name them.
    pub fn delete(&self, actor: &str, account: &str, now: i64) -> Result<()> {
        let db = self.db.lock();
        let anonymous = format!("deleted:{}", &ulid::Ulid::new().to_string()[..10]);
        for table in ["account_roles", "grants", "titles", "inventory", "progress", "playstyle", "opt_in", "bans"] {
            db.execute(&format!("DELETE FROM {table} WHERE account = ?1"), params![account])?;
        }
        db.execute("UPDATE ledger SET account = ?1 WHERE account = ?2", params![anonymous, account])?;
        db.execute("DELETE FROM accounts WHERE id = ?1", params![account])?;
        Self::audit(&db, now, actor, "account.delete", &anonymous, json!({}), None)
    }

    pub fn audit_log(&self, limit: i64) -> Result<Vec<AuditEntry>> {
        let db = self.db.lock();
        let mut stmt = db.prepare("SELECT id, time, actor, action, target, detail, revert, reverted FROM audit_log ORDER BY id DESC LIMIT ?1")?;
        let entries = stmt
            .query_map(params![limit], |r| {
                let detail: String = r.get(5)?;
                let revert: Option<String> = r.get(6)?;
                Ok(AuditEntry {
                    id: r.get(0)?,
                    time: r.get(1)?,
                    actor: r.get(2)?,
                    action: r.get(3)?,
                    target: r.get(4)?,
                    detail: serde_json::from_str(&detail).unwrap_or(Value::Null),
                    revertible: revert.is_some(),
                    reverted: r.get::<_, i64>(7)? != 0,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(entries)
    }

    /// Undoes an audited change (a role, grant, title, item or ban), itself audited. Ledger lines are reverted by
    /// appending the opposite amount (the ledger is never edited).
    pub fn revert(&self, actor: &str, id: i64, now: i64) -> Result<()> {
        let (revert, reverted): (Option<String>, i64) = self.db.lock().query_row("SELECT revert, reverted FROM audit_log WHERE id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?)))?;
        if reverted != 0 {
            bail!("already reverted");
        }
        let revert: Value = serde_json::from_str(&revert.ok_or_else(|| anyhow!("this change can't be reverted"))?)?;
        let account = revert["account"].as_str().unwrap_or_default().to_string();
        match revert["kind"].as_str() {
            Some("role") => self.set_role(actor, &account, revert["role"].as_str().unwrap_or_default(), revert["on"].as_bool().unwrap_or(false), now)?,
            Some("title") => self.set_title(actor, &account, revert["title"].as_str().unwrap_or_default(), revert["on"].as_bool().unwrap_or(false), now)?,
            Some("item") => {
                self.add_item(actor, &account, revert["item"].as_str().unwrap_or_default(), revert["count"].as_i64().unwrap_or(0), now)?;
            }
            Some("grant") => {
                let db = self.db.lock();
                db.execute("DELETE FROM grants WHERE account = ?1 AND cap = ?2", params![account, revert["cap"].as_str().unwrap_or_default()])?;
                Self::audit(&db, now, actor, "grant.take", &account, json!({ "cap": revert["cap"] }), None)?;
            }
            Some("unban") => {
                let db = self.db.lock();
                db.execute("DELETE FROM bans WHERE account = ?1", params![account])?;
                Self::audit(&db, now, actor, "unban", &account, json!({}), None)?;
            }
            Some("ledger") => {
                self.ledger_append(actor, &account, revert["amount"].as_i64().unwrap_or(0), revert["currency"].as_str().unwrap_or_default(), "reverted", &revert["ref"].to_string(), now)?;
            }
            _ => bail!("unknown revert"),
        }
        self.db.lock().execute("UPDATE audit_log SET reverted = 1 WHERE id = ?1", params![id])?;
        Ok(())
    }

    /// Accounts for the Player View: id, name, roles, last seen.
    pub fn accounts(&self) -> Result<Vec<Value>> {
        let ids: Vec<(String, String, Option<i64>)> = {
            let db = self.db.lock();
            let mut stmt = db.prepare("SELECT id, name, last_seen FROM accounts ORDER BY name")?;
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<Result<Vec<_>, _>>()?
        };
        ids.into_iter()
            .map(|(id, name, last_seen)| Ok(json!({ "id": id, "name": name, "lastSeen": last_seen, "roles": self.roles(&id)? })))
            .collect()
    }
}

/// Checks a session token against a hub's public key (what region servers do).
pub fn verify_with(public_key: &str, token: &str, now: i64) -> Result<Claims> {
    let (payload, signature) = token.split_once('.').ok_or_else(|| anyhow!("not a session token"))?;
    let key_bytes: [u8; 32] = B64.decode(public_key)?.try_into().map_err(|_| anyhow!("bad public key"))?;
    let key = VerifyingKey::from_bytes(&key_bytes)?;
    let signature_bytes: [u8; 64] = B64.decode(signature)?.try_into().map_err(|_| anyhow!("bad signature"))?;
    key.verify(payload.as_bytes(), &Signature::from_bytes(&signature_bytes)).map_err(|_| anyhow!("the token's signature doesn't match"))?;
    let claims: Claims = serde_json::from_slice(&B64.decode(payload)?)?;
    if claims.exp <= now {
        bail!("the session has expired");
    }
    Ok(claims)
}

mod module;
pub use module::SimModule;

#[cfg(test)]
mod tests;
