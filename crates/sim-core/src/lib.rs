//! Superqvrn kernel core.
//!
//! * [`command`] – the Command bus: every mutation in every app is a named, schema-described command.
//! * [`event`] – broadcast events (command results, file changes, run progress).
//! * [`config`] – format-agnostic layered config loading (JSON, JSON5, TOML, YAML, Markdown front matter).
//! * [`schema`] – registry of config kinds -> JSON Schema, exportable for editor autocomplete.
//! * [`workspace`] – workspace discovery and the `superqvrn.toml` model.
//! * [`watch`] – file watcher with debouncing.

pub mod command;
pub mod config;
pub mod error;
pub mod event;
pub mod schema;
pub mod watch;
pub mod workspace;

pub use command::{CommandBus, CommandCtx, CommandHandler, CommandSpec};
pub use error::{SimError, SimResult, SqError, SqResult};
pub use event::{Event, EventBus};
pub use workspace::{Workspace, WorkspaceConfig};

/// Re-export so downstream crates use the same serde_json.
pub use serde_json::{json, Value};

/// New sortable unique id (ULID string).
pub fn new_id() -> String {
    ulid::Ulid::new().to_string()
}

/// Current UTC time as RFC 3339.
pub fn now() -> String {
    chrono::Utc::now().to_rfc3339()
}

/// Content hash (BLAKE3, hex) used for caching and dedup across the kernel.
pub fn content_hash(bytes: &[u8]) -> String {
    blake3::hash(bytes).to_hex().to_string()
}
