use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tokio::sync::Semaphore;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct FetcherConfig {
    pub user_agent: String,
    /// Minimum delay between requests to the same host (robots `Crawl-delay` can raise it).
    pub min_delay_ms: u64,
    pub timeout_ms: u64,
    pub max_concurrency: usize,
    pub max_bytes: usize,
    /// Respect robots.txt. Polite mode is the default and can't be disabled in shared deployments.
    pub respect_robots: bool,
}

impl Default for FetcherConfig {
    fn default() -> Self {
        Self {
            user_agent: "SuperqvrnBot/0.1 (+https://github.com/superqvrn; polite crawler)".into(),
            min_delay_ms: 1000,
            timeout_ms: 20_000,
            max_concurrency: 4,
            max_bytes: 5 << 20,
            respect_robots: true,
        }
    }
}

struct Robots {
    robot: Option<texting_robots::Robot>,
    delay: Option<Duration>,
}

#[derive(Clone)]
pub struct Fetcher {
    cfg: FetcherConfig,
    client: reqwest::Client,
    robots: Arc<Mutex<HashMap<String, Arc<Robots>>>>,
    last_hit: Arc<Mutex<HashMap<String, Instant>>>,
    sem: Arc<Semaphore>,
}

impl Fetcher {
    pub fn new(cfg: FetcherConfig) -> Self {
        let client = reqwest::Client::builder()
            .user_agent(cfg.user_agent.clone())
            .timeout(Duration::from_millis(cfg.timeout_ms))
            .redirect(reqwest::redirect::Policy::limited(5))
            .build()
            .expect("http client");
        Self {
            sem: Arc::new(Semaphore::new(cfg.max_concurrency.max(1))),
            cfg,
            client,
            robots: Default::default(),
            last_hit: Default::default(),
        }
    }

    pub fn config(&self) -> &FetcherConfig {
        &self.cfg
    }

    fn origin(u: &url::Url) -> String {
        format!("{}://{}", u.scheme(), u.host_str().unwrap_or("")) + &u.port().map(|p| format!(":{p}")).unwrap_or_default()
    }

    async fn robots_for(&self, u: &url::Url) -> Arc<Robots> {
        let origin = Self::origin(u);
        if let Some(r) = self.robots.lock().get(&origin).cloned() {
            return r;
        }
        let txt = match self.client.get(format!("{origin}/robots.txt")).send().await {
            Ok(r) if r.status().is_success() => r.bytes().await.ok(),
            _ => None,
        };
        let robot = txt.and_then(|b| texting_robots::Robot::new(&self.cfg.user_agent, &b).ok());
        let delay = robot.as_ref().and_then(|r| r.delay).map(|d| Duration::from_secs_f32(d.min(30.0)));
        let r = Arc::new(Robots { robot, delay });
        self.robots.lock().insert(origin, r.clone());
        r
    }

    /// Is this URL allowed by robots.txt?
    pub async fn allowed(&self, u: &url::Url) -> bool {
        if !self.cfg.respect_robots {
            return true;
        }
        let r = self.robots_for(u).await;
        match &r.robot {
            Some(robot) => robot.allowed(u.as_str()),
            None => true,
        }
    }

    async fn polite_wait(&self, u: &url::Url) {
        let origin = Self::origin(u);
        let robots_delay = if self.cfg.respect_robots { self.robots_for(u).await.delay } else { None };
        let min = Duration::from_millis(self.cfg.min_delay_ms).max(robots_delay.unwrap_or_default());
        loop {
            let wait = {
                let mut map = self.last_hit.lock();
                let now = Instant::now();
                match map.get(&origin) {
                    Some(t) if now.duration_since(*t) < min => Some(min - now.duration_since(*t)),
                    _ => {
                        map.insert(origin.clone(), now);
                        None
                    }
                }
            };
            match wait {
                Some(w) => tokio::time::sleep(w).await,
                None => return,
            }
        }
    }

    pub async fn get_bytes(&self, u: &url::Url) -> anyhow::Result<Vec<u8>> {
        let _permit = self.sem.acquire().await?;
        self.polite_wait(u).await;
        let resp = self.client.get(u.clone()).send().await?;
        if !resp.status().is_success() {
            anyhow::bail!("HTTP {}", resp.status());
        }
        let bytes = resp.bytes().await?;
        if bytes.len() > self.cfg.max_bytes {
            anyhow::bail!("response too large ({} bytes)", bytes.len());
        }
        Ok(bytes.to_vec())
    }

    pub async fn get_text(&self, u: &url::Url) -> anyhow::Result<String> {
        let b = self.get_bytes(u).await?;
        Ok(String::from_utf8_lossy(&b).into_owned())
    }
}
