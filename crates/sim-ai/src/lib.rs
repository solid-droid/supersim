//! `sim-ai` — the shared, local-first AI layer.
//!
//! * Talks to any **OpenAI-compatible** endpoint: llama.cpp `llama-server`, Ollama, LM Studio,
//!   vLLM, LocalAI… — all free and local. Paid endpoints are skipped while the cap is $0.
//! * Falls back to a built-in **offline model** (extractive, schema-aware heuristics) so every
//!   feature works with zero setup, in tests, and on a plane.
//! * Caches identical requests, repairs/validates JSON output against a schema, and keeps stats
//!   (calls, cache hits, escalations) for the cost dashboard.

mod offline;

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub use offline::Offline;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub struct Message {
    pub role: String,
    pub content: String,
}

impl Message {
    pub fn system(c: impl Into<String>) -> Self {
        Self { role: "system".into(), content: c.into() }
    }
    pub fn user(c: impl Into<String>) -> Self {
        Self { role: "user".into(), content: c.into() }
    }
    pub fn assistant(c: impl Into<String>) -> Self {
        Self { role: "assistant".into(), content: c.into() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatRequest {
    pub messages: Vec<Message>,
    /// A model id, or a logical tier (`small`, `big`) resolved via config.
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default = "default_temp")]
    pub temperature: f32,
    #[serde(default = "default_max")]
    pub max_tokens: u32,
    /// When set, the provider is asked for JSON conforming to this schema.
    #[serde(default)]
    pub json_schema: Option<Value>,
    /// Deterministic seed (honoured by llama-server and the offline model).
    #[serde(default)]
    pub seed: Option<u64>,
}

fn default_temp() -> f32 {
    0.4
}
fn default_max() -> u32 {
    700
}

impl ChatRequest {
    pub fn new(messages: Vec<Message>) -> Self {
        Self { messages, model: None, temperature: default_temp(), max_tokens: default_max(), json_schema: None, seed: None }
    }
    pub fn simple(system: &str, user: &str) -> Self {
        Self::new(vec![Message::system(system), Message::user(user)])
    }
    pub fn model(mut self, m: impl Into<String>) -> Self {
        self.model = Some(m.into());
        self
    }
    pub fn schema(mut self, s: Value) -> Self {
        self.json_schema = Some(s);
        self
    }
    pub fn seed(mut self, s: u64) -> Self {
        self.seed = Some(s);
        self
    }
    pub fn temperature(mut self, t: f32) -> Self {
        self.temperature = t;
        self
    }
    fn cache_key(&self) -> String {
        sim_core::content_hash(serde_json::to_string(self).unwrap_or_default().as_bytes())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct Usage {
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ChatResponse {
    pub text: String,
    pub provider: String,
    pub model: String,
    pub usage: Usage,
    pub cached: bool,
    pub elapsed_ms: u64,
}

#[async_trait]
pub trait Provider: Send + Sync {
    fn name(&self) -> &str;
    async fn chat(&self, req: &ChatRequest) -> anyhow::Result<ChatResponse>;
    async fn healthy(&self) -> bool;
}

/// Any OpenAI-compatible `/v1/chat/completions` endpoint.
pub struct OpenAiCompat {
    name: String,
    base_url: String,
    api_key: Option<String>,
    client: reqwest::Client,
    health: Mutex<Option<(Instant, bool)>>,
}

impl OpenAiCompat {
    pub fn new(name: impl Into<String>, base_url: impl Into<String>, api_key: Option<String>) -> Self {
        Self {
            name: name.into(),
            base_url: base_url.into().trim_end_matches('/').to_string(),
            api_key,
            client: reqwest::Client::builder().timeout(Duration::from_secs(300)).build().expect("http client"),
            health: Mutex::new(None),
        }
    }
}

#[async_trait]
impl Provider for OpenAiCompat {
    fn name(&self) -> &str {
        &self.name
    }

    async fn healthy(&self) -> bool {
        if let Some((at, ok)) = *self.health.lock() {
            if at.elapsed() < Duration::from_secs(if ok { 60 } else { 10 }) {
                return ok;
            }
        }
        let mut rq = self.client.get(format!("{}/models", self.base_url)).timeout(Duration::from_millis(800));
        if let Some(k) = &self.api_key {
            rq = rq.bearer_auth(k);
        }
        let ok = matches!(rq.send().await, Ok(r) if r.status().is_success());
        *self.health.lock() = Some((Instant::now(), ok));
        ok
    }

    async fn chat(&self, req: &ChatRequest) -> anyhow::Result<ChatResponse> {
        let start = Instant::now();
        let mut body = json!({
            "model": req.model.clone().unwrap_or_else(|| "default".into()),
            "messages": req.messages,
            "temperature": req.temperature,
            "max_tokens": req.max_tokens,
            "stream": false,
        });
        if let Some(seed) = req.seed {
            body["seed"] = json!(seed);
        }
        if let Some(schema) = &req.json_schema {
            body["response_format"] = json!({
                "type": "json_schema",
                "json_schema": {"name": "output", "schema": schema, "strict": true}
            });
        }
        let mut rq = self.client.post(format!("{}/chat/completions", self.base_url)).json(&body);
        if let Some(k) = &self.api_key {
            rq = rq.bearer_auth(k);
        }
        let resp = rq.send().await?;
        let status = resp.status();
        let v: Value = resp.json().await?;
        if !status.is_success() {
            anyhow::bail!("{} returned {}: {}", self.name, status, v);
        }
        let text = v["choices"][0]["message"]["content"].as_str().unwrap_or_default().to_string();
        Ok(ChatResponse {
            text,
            provider: self.name.clone(),
            model: v["model"].as_str().unwrap_or("unknown").to_string(),
            usage: Usage {
                prompt_tokens: v["usage"]["prompt_tokens"].as_u64().unwrap_or(0) as u32,
                completion_tokens: v["usage"]["completion_tokens"].as_u64().unwrap_or(0) as u32,
            },
            cached: false,
            elapsed_ms: start.elapsed().as_millis() as u64,
        })
    }
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct AiStats {
    pub calls: u64,
    pub cache_hits: u64,
    pub offline_calls: u64,
    pub provider_errors: u64,
    pub json_repairs: u64,
}

/// The router every app uses.
#[derive(Clone)]
pub struct Ai {
    providers: Arc<Vec<Arc<dyn Provider>>>,
    models: Arc<HashMap<String, String>>,
    offline: Arc<Offline>,
    offline_fallback: bool,
    cache: Arc<Mutex<HashMap<String, ChatResponse>>>,
    stats: Arc<Mutex<AiStats>>,
}

impl Ai {
    /// Build from workspace config. Paid endpoints are excluded while `monthly_cap_usd == 0`.
    pub fn from_config(cfg: &sim_core::workspace::AiConfig) -> Self {
        let providers: Vec<Arc<dyn Provider>> = cfg
            .endpoints
            .iter()
            .filter(|e| !e.paid || cfg.monthly_cap_usd > 0.0)
            .map(|e| Arc::new(OpenAiCompat::new(&e.name, &e.base_url, e.api_key.clone())) as Arc<dyn Provider>)
            .collect();
        Self::new(providers, cfg.models.clone().into_iter().collect(), cfg.offline_fallback)
    }

    pub fn new(providers: Vec<Arc<dyn Provider>>, models: HashMap<String, String>, offline_fallback: bool) -> Self {
        Self {
            providers: Arc::new(providers),
            models: Arc::new(models),
            offline: Arc::new(Offline),
            offline_fallback,
            cache: Default::default(),
            stats: Default::default(),
        }
    }

    /// Offline-only router (tests, first run).
    pub fn offline() -> Self {
        Self::new(vec![], HashMap::new(), true)
    }

    pub fn stats(&self) -> AiStats {
        self.stats.lock().clone()
    }

    pub async fn status(&self) -> Value {
        let mut eps = vec![];
        for p in self.providers.iter() {
            eps.push(json!({"name": p.name(), "healthy": p.healthy().await}));
        }
        json!({"endpoints": eps, "offline_fallback": self.offline_fallback, "stats": self.stats()})
    }

    fn resolve_model(&self, req: &ChatRequest) -> ChatRequest {
        let mut r = req.clone();
        if let Some(m) = &r.model {
            if let Some(mapped) = self.models.get(m) {
                r.model = Some(mapped.clone());
            }
        }
        r
    }

    pub async fn chat(&self, req: ChatRequest) -> anyhow::Result<ChatResponse> {
        let req = self.resolve_model(&req);
        let key = req.cache_key();
        self.stats.lock().calls += 1;
        if let Some(hit) = self.cache.lock().get(&key).cloned() {
            self.stats.lock().cache_hits += 1;
            return Ok(ChatResponse { cached: true, ..hit });
        }
        let mut last_err = None;
        for p in self.providers.iter() {
            if !p.healthy().await {
                continue;
            }
            match p.chat(&req).await {
                Ok(r) => {
                    self.cache.lock().insert(key, r.clone());
                    return Ok(r);
                }
                Err(e) => {
                    self.stats.lock().provider_errors += 1;
                    tracing::warn!("provider {} failed: {e}", p.name());
                    last_err = Some(e);
                }
            }
        }
        if self.offline_fallback {
            self.stats.lock().offline_calls += 1;
            let r = self.offline.chat(&req).await?;
            self.cache.lock().insert(key, r.clone());
            return Ok(r);
        }
        Err(last_err.unwrap_or_else(|| anyhow::anyhow!("no AI provider available (start llama-server or Ollama, or enable offline_fallback)")))
    }

    /// Ask for JSON matching `schema`. Repairs common issues (code fences, prose around JSON),
    /// validates, and falls back to the offline model's schema-conforming output.
    pub async fn json(&self, req: ChatRequest, schema: Value) -> anyhow::Result<Value> {
        Ok(self.json_meta(req, schema).await?.0)
    }

    /// Like [`Ai::json`] but also returns which provider produced the answer (`offline` when the
    /// heuristic floor was used), so callers can weight model judgement accordingly.
    pub async fn json_meta(&self, req: ChatRequest, schema: Value) -> anyhow::Result<(Value, String)> {
        let req = req.schema(schema.clone());
        let resp = self.chat(req.clone()).await?;
        let validator = jsonschema::validator_for(&schema).ok();
        if let Some(v) = extract_json(&resp.text) {
            if validator.as_ref().map(|val| val.is_valid(&v)).unwrap_or(true) {
                return Ok((v, resp.provider));
            }
        }
        self.stats.lock().json_repairs += 1;
        let off = self.offline.chat(&req).await?;
        let v = extract_json(&off.text).ok_or_else(|| anyhow::anyhow!("model did not return JSON"))?;
        Ok((v, "offline".into()))
    }

    /// Plain text completion helper.
    pub async fn text(&self, system: &str, user: &str) -> anyhow::Result<String> {
        Ok(self.chat(ChatRequest::simple(system, user)).await?.text)
    }
}

/// Pull the first JSON object/array out of a model response.
pub fn extract_json(text: &str) -> Option<Value> {
    let t = text.trim();
    if let Ok(v) = serde_json::from_str::<Value>(t) {
        return Some(v);
    }
    let stripped = t.trim_start_matches("```json").trim_start_matches("```").trim_end_matches("```").trim();
    if let Ok(v) = serde_json::from_str::<Value>(stripped) {
        return Some(v);
    }
    for (open, close) in [('{', '}'), ('[', ']')] {
        if let (Some(s), Some(e)) = (t.find(open), t.rfind(close)) {
            if e > s {
                if let Ok(v) = serde_json::from_str::<Value>(&t[s..=e]) {
                    return Some(v);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_json_from_chatty_output() {
        assert_eq!(extract_json("```json\n{\"a\":1}\n```"), Some(json!({"a": 1})));
        assert_eq!(extract_json("Sure! Here it is: {\"a\": [1,2]} hope it helps"), Some(json!({"a": [1, 2]})));
        assert_eq!(extract_json("no json"), None);
    }

    #[tokio::test]
    async fn offline_router_answers_and_caches() {
        let ai = Ai::offline();
        let r1 = ai.chat(ChatRequest::simple("Summarize.", "Rust is fast. Rust is safe. Bananas are yellow.")).await.unwrap();
        assert_eq!(r1.provider, "offline");
        assert!(!r1.text.is_empty());
        let r2 = ai.chat(ChatRequest::simple("Summarize.", "Rust is fast. Rust is safe. Bananas are yellow.")).await.unwrap();
        assert!(r2.cached);
        assert_eq!(ai.stats().cache_hits, 1);
    }

    #[tokio::test]
    async fn json_mode_always_validates() {
        let ai = Ai::offline();
        let schema = json!({
            "type": "object",
            "properties": {
                "stance": {"type": "string", "enum": ["for", "against"]},
                "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                "points": {"type": "array", "items": {"type": "string"}}
            },
            "required": ["stance", "confidence", "points"]
        });
        let v = ai.json(ChatRequest::simple("Debate.", "Should cities ban cars? Cars pollute. Cars are convenient."), schema.clone()).await.unwrap();
        assert!(jsonschema::validator_for(&schema).unwrap().is_valid(&v), "{v}");
    }

    #[tokio::test]
    async fn uses_openai_compatible_endpoint_when_healthy() {
        use axum::{routing::{get, post}, Json, Router};
        let app = Router::new()
            .route("/v1/models", get(|| async { Json(json!({"data": [{"id": "tiny"}]})) }))
            .route("/v1/chat/completions", post(|Json(body): Json<Value>| async move {
                let last = body["messages"].as_array().unwrap().last().unwrap()["content"].as_str().unwrap().to_string();
                Json(json!({"model": "tiny", "choices": [{"message": {"content": format!("echo: {last}")}}], "usage": {"prompt_tokens": 3, "completion_tokens": 2}}))
            }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let p: Arc<dyn Provider> = Arc::new(OpenAiCompat::new("local", format!("http://{addr}/v1"), None));
        let ai = Ai::new(vec![p], HashMap::from([("small".into(), "tiny".into())]), false);
        let r = ai.chat(ChatRequest::simple("s", "hello").model("small")).await.unwrap();
        assert_eq!(r.text, "echo: hello");
        assert_eq!(r.provider, "local");
        assert_eq!(r.usage.completion_tokens, 2);
    }

    #[tokio::test]
    async fn unreachable_endpoint_falls_back_offline() {
        let p: Arc<dyn Provider> = Arc::new(OpenAiCompat::new("dead", "http://127.0.0.1:9/v1", None));
        let ai = Ai::new(vec![p], HashMap::new(), true);
        let r = ai.chat(ChatRequest::simple("s", "hello world")).await.unwrap();
        assert_eq!(r.provider, "offline");
    }
}
