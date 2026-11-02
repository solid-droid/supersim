//! The offline model: deterministic, extractive, schema-aware heuristics.
//!
//! It is not a language model — it is the *floor* that keeps every feature working with no
//! model installed: it summarises by sentence salience, takes the role named in the system prompt,
//! and always returns JSON that validates against the requested schema.

use std::collections::HashMap;
use std::time::Instant;

use async_trait::async_trait;
use serde_json::{json, Map, Value};

use crate::{ChatRequest, ChatResponse, Provider, Usage};

pub struct Offline;

const STOP: &[&str] = &[
    "the", "a", "an", "and", "or", "but", "of", "to", "in", "on", "for", "with", "is", "are", "was", "were", "be", "been",
    "it", "this", "that", "these", "those", "as", "at", "by", "from", "we", "you", "they", "he", "she", "i", "not", "no",
    "do", "does", "did", "have", "has", "had", "will", "would", "should", "can", "could", "may", "might", "your", "our",
    "their", "its", "if", "then", "than", "so", "such", "into", "about", "over", "also", "more", "most", "very", "just",
];

pub(crate) fn sentences(text: &str) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    for ch in text.chars() {
        cur.push(ch);
        if matches!(ch, '.' | '!' | '?' | '\n') {
            let s = cur.trim().trim_start_matches(['-', '*', '#', ' ']).trim().to_string();
            if s.split_whitespace().count() >= 2 {
                out.push(s);
            }
            cur.clear();
        }
    }
    let s = cur.trim().to_string();
    if s.split_whitespace().count() >= 2 {
        out.push(s);
    }
    out
}

fn words(s: &str) -> impl Iterator<Item = String> + '_ {
    s.split(|c: char| !c.is_alphanumeric()).filter(|w| w.len() > 2).map(|w| w.to_lowercase()).filter(|w| !STOP.contains(&w.as_str()))
}

/// Top `k` salient sentences, in original order.
pub(crate) fn summarize(text: &str, k: usize) -> Vec<String> {
    let sents = sentences(text);
    if sents.len() <= k {
        return sents;
    }
    let mut freq: HashMap<String, f64> = HashMap::new();
    for w in words(text) {
        *freq.entry(w).or_default() += 1.0;
    }
    let mut scored: Vec<(usize, f64)> = sents
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let ws: Vec<String> = words(s).collect();
            let score = if ws.is_empty() { 0.0 } else { ws.iter().map(|w| freq[w]).sum::<f64>() / (ws.len() as f64).sqrt() };
            (i, score - i as f64 * 0.01) // slight lead bias
        })
        .collect();
    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let mut idx: Vec<usize> = scored.into_iter().take(k).map(|(i, _)| i).collect();
    idx.sort();
    idx.into_iter().map(|i| sents[i].clone()).collect()
}

fn role_of(system: &str) -> Option<String> {
    let lower = system.to_lowercase();
    for marker in ["you are the ", "you are a ", "you are an ", "role: "] {
        if let Some(i) = lower.find(marker) {
            let rest = &system[i + marker.len()..];
            let role: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == ' ' || *c == '-').collect();
            let role = role.split_whitespace().take(3).collect::<Vec<_>>().join(" ");
            if !role.is_empty() {
                return Some(role);
            }
        }
    }
    None
}

fn stable_hash(s: &str) -> u64 {
    let mut h: u64 = 1469598103934665603;
    for b in s.bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(1099511628211);
    }
    h
}

struct Ctx<'a> {
    system: &'a str,
    user: &'a str,
    summary: Vec<String>,
    seed: u64,
}

impl Ctx<'_> {
    fn sentence(&self, i: usize) -> String {
        if self.summary.is_empty() {
            return self.user.chars().take(200).collect();
        }
        self.summary[i % self.summary.len()].clone()
    }
    fn negative_role(&self) -> bool {
        let l = self.system.to_lowercase();
        ["against", "opponent", "con ", "skeptic", "critic", "devil", "red team", "prosecutor"].iter().any(|k| l.contains(k))
    }
}

fn synth(schema: &Value, name: &str, cx: &Ctx, depth: usize) -> Value {
    if depth > 6 {
        return Value::Null;
    }
    if let Some(c) = schema.get("const") {
        return c.clone();
    }
    if let Some(e) = schema.get("enum").and_then(|e| e.as_array()) {
        if e.is_empty() {
            return Value::Null;
        }
        // Debate-style enums: pick the stance matching the role.
        let lowered: Vec<String> = e.iter().map(|v| v.as_str().unwrap_or("").to_lowercase()).collect();
        for (neg, pos) in [("against", "for"), ("no", "yes"), ("reject", "accept"), ("false", "true"), ("con", "pro")] {
            if let (Some(n), Some(p)) = (lowered.iter().position(|x| x == neg), lowered.iter().position(|x| x == pos)) {
                return e[if cx.negative_role() { n } else { p }].clone();
            }
        }
        return e[(cx.seed as usize) % e.len()].clone();
    }
    for key in ["anyOf", "oneOf"] {
        if let Some(opts) = schema.get(key).and_then(|v| v.as_array()) {
            if let Some(first) = opts.first() {
                return synth(first, name, cx, depth + 1);
            }
        }
    }
    let ty = match schema.get("type") {
        Some(Value::String(t)) => t.clone(),
        Some(Value::Array(ts)) => ts.iter().filter_map(|t| t.as_str()).find(|t| *t != "null").unwrap_or("null").to_string(),
        _ if schema.get("properties").is_some() => "object".into(),
        _ => "string".into(),
    };
    let lname = name.to_lowercase();
    match ty.as_str() {
        "object" => {
            let mut m = Map::new();
            if let Some(props) = schema.get("properties").and_then(|p| p.as_object()) {
                for (k, s) in props {
                    m.insert(k.clone(), synth(s, k, cx, depth + 1));
                }
            }
            Value::Object(m)
        }
        "array" => {
            let min = schema.get("minItems").and_then(|v| v.as_u64()).unwrap_or(1) as usize;
            let max = schema.get("maxItems").and_then(|v| v.as_u64()).unwrap_or(3) as usize;
            let n = min.max(cx.summary.len().min(max)).max(min).min(max.max(min));
            let item = schema.get("items").cloned().unwrap_or(json!({"type": "string"}));
            Value::Array((0..n).map(|i| {
                let sub = Ctx { system: cx.system, user: cx.user, summary: rotate(&cx.summary, i), seed: cx.seed.wrapping_add(i as u64) };
                synth(&item, name, &sub, depth + 1)
            }).collect())
        }
        "number" | "integer" => {
            let min = schema.get("minimum").and_then(|v| v.as_f64());
            let max = schema.get("maximum").and_then(|v| v.as_f64());
            let base = if lname.contains("confidence") || lname.contains("prob") || lname.contains("score") {
                0.55 + (cx.seed % 30) as f64 / 100.0
            } else {
                match (min, max) {
                    (Some(a), Some(b)) => (a + b) / 2.0,
                    (Some(a), None) => a,
                    (None, Some(b)) => b.min(1.0),
                    _ => 1.0,
                }
            };
            let v = match (min, max) {
                (Some(a), Some(b)) => base.clamp(a, b),
                (Some(a), None) => base.max(a),
                (None, Some(b)) => base.min(b),
                _ => base,
            };
            if ty == "integer" { json!(v.round() as i64) } else { json!((v * 100.0).round() / 100.0) }
        }
        "boolean" => json!(!cx.negative_role()),
        "null" => Value::Null,
        _ => {
            let s = if lname.contains("url") || lname.contains("link") {
                cx.user.split_whitespace().find(|w| w.starts_with("http")).unwrap_or("").to_string()
            } else if lname.contains("title") || lname.contains("name") || lname.contains("label") || lname.contains("topic") {
                let first = cx.sentence(0);
                first.split_whitespace().take(7).collect::<Vec<_>>().join(" ").trim_end_matches(['.', ',', ':']).to_string()
            } else if lname.contains("summary") || lname.contains("answer") || lname.contains("text") || lname.contains("argument") || lname.contains("reason") || lname.contains("rationale") || lname.contains("content") {
                let take = 2.min(cx.summary.len().max(1));
                let body = rotate(&cx.summary, 0).into_iter().take(take).collect::<Vec<_>>().join(" ");
                prefix_role(cx, &body)
            } else {
                cx.sentence(0)
            };
            let max = schema.get("maxLength").and_then(|v| v.as_u64()).map(|m| m as usize);
            Value::String(match max { Some(m) => s.chars().take(m).collect(), None => s })
        }
    }
}

fn rotate(v: &[String], n: usize) -> Vec<String> {
    if v.is_empty() {
        return vec![];
    }
    let k = n % v.len();
    v[k..].iter().chain(v[..k].iter()).cloned().collect()
}

fn prefix_role(cx: &Ctx, body: &str) -> String {
    match role_of(cx.system) {
        Some(role) => format!("As the {role}: {body}"),
        None => body.to_string(),
    }
}

#[async_trait]
impl Provider for Offline {
    fn name(&self) -> &str {
        "offline"
    }

    async fn healthy(&self) -> bool {
        true
    }

    async fn chat(&self, req: &ChatRequest) -> anyhow::Result<ChatResponse> {
        let start = Instant::now();
        let system = req.messages.iter().filter(|m| m.role == "system").map(|m| m.content.as_str()).collect::<Vec<_>>().join("\n");
        let user = req.messages.iter().filter(|m| m.role != "system").map(|m| m.content.as_str()).collect::<Vec<_>>().join("\n");
        let seed = req.seed.unwrap_or_else(|| stable_hash(&format!("{system}{user}")));
        let summary = summarize(&user, 4);
        let cx = Ctx { system: &system, user: &user, summary, seed };
        let text = match &req.json_schema {
            Some(schema) => synth(schema, "root", &cx, 0).to_string(),
            None => {
                let body = summarize(&user, 3).join(" ");
                if body.is_empty() { "(offline model) Nothing to summarise.".to_string() } else { prefix_role(&cx, &body) }
            }
        };
        Ok(ChatResponse {
            usage: Usage { prompt_tokens: (user.len() / 4) as u32, completion_tokens: (text.len() / 4) as u32 },
            text,
            provider: "offline".into(),
            model: "offline-heuristic".into(),
            cached: false,
            elapsed_ms: start.elapsed().as_millis() as u64,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summary_prefers_salient_sentences() {
        let t = "Rust is a systems language. Rust is memory safe. My cat likes milk. Rust has zero cost abstractions.";
        let s = summarize(t, 2);
        assert_eq!(s.len(), 2);
        assert!(s.iter().all(|x| x.contains("Rust")), "{s:?}");
    }

    #[test]
    fn role_detection() {
        assert_eq!(role_of("You are the opponent in a debate."), Some("opponent in a".into()));
        assert_eq!(role_of("no role"), None);
    }

    #[tokio::test]
    async fn stance_follows_role() {
        let schema = json!({"type":"object","properties":{"stance":{"enum":["for","against"]}}});
        let pro = Offline.chat(&ChatRequest::simple("You are the proponent.", "Topic X. Fact a. Fact b.").schema(schema.clone())).await.unwrap();
        let con = Offline.chat(&ChatRequest::simple("You are the opponent arguing against.", "Topic X. Fact a. Fact b.").schema(schema)).await.unwrap();
        assert!(pro.text.contains("\"for\""), "{}", pro.text);
        assert!(con.text.contains("\"against\""), "{}", con.text);
    }
}
