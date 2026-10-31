use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::broadcast;

/// A kernel event. Topics are dotted (`command.done`, `fs.changed`, `hoop.artifact`, …).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Event {
    pub id: String,
    pub ts: String,
    pub topic: String,
    pub payload: Value,
}

impl Event {
    pub fn new(topic: impl Into<String>, payload: Value) -> Self {
        Self { id: crate::new_id(), ts: crate::now(), topic: topic.into(), payload }
    }
}

/// Cheap-to-clone broadcast bus. Slow subscribers lag rather than block publishers.
#[derive(Clone)]
pub struct EventBus {
    tx: broadcast::Sender<Event>,
}

impl Default for EventBus {
    fn default() -> Self {
        Self::new(4096)
    }
}

impl EventBus {
    pub fn new(capacity: usize) -> Self {
        let (tx, _) = broadcast::channel(capacity);
        Self { tx }
    }

    pub fn publish(&self, event: Event) {
        // No subscribers is fine.
        let _ = self.tx.send(event);
    }

    pub fn emit(&self, topic: impl Into<String>, payload: Value) {
        self.publish(Event::new(topic, payload));
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Event> {
        self.tx.subscribe()
    }
}

/// Returns true if `topic` matches `pattern` where `*` matches one segment and a trailing `**` matches the rest.
pub fn topic_matches(pattern: &str, topic: &str) -> bool {
    let mut p = pattern.split('.');
    let mut t = topic.split('.');
    loop {
        match (p.next(), t.next()) {
            (Some("**"), _) => return true,
            (Some("*"), Some(_)) => continue,
            (Some(a), Some(b)) if a == b => continue,
            (None, None) => return true,
            _ => return false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn topic_patterns() {
        assert!(topic_matches("hoop.*", "hoop.artifact"));
        assert!(!topic_matches("hoop.*", "hoop.artifact.new"));
        assert!(topic_matches("hoop.**", "hoop.artifact.new"));
        assert!(topic_matches("fs.changed", "fs.changed"));
        assert!(!topic_matches("fs.changed", "fs.removed"));
    }

    #[tokio::test]
    async fn publish_subscribe() {
        let bus = EventBus::default();
        let mut rx = bus.subscribe();
        bus.emit("x.y", serde_json::json!({"a": 1}));
        let e = rx.recv().await.unwrap();
        assert_eq!(e.topic, "x.y");
        assert_eq!(e.payload["a"], 1);
    }
}
