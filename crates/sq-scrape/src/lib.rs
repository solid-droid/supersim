//! `sq-scrape` — the scraping engine behind SuperHoop's scraper agents and SuperKrypt's sources.
//!
//! Polite by default and **not overridable for shared deployments**: honours robots.txt and
//! `Crawl-delay`, rate-limits per host, sends an identifying User-Agent, dedupes by URL and
//! content hash. Everything is configured by a [`CrawlSpec`] file:
//!
//! ```toml
//! seeds = ["https://example.org/blog/"]
//! max_pages = 50
//! max_depth = 2
//! same_host = true
//! allow = ["/blog/"]
//! deny  = ["\\.(pdf|zip)$"]
//! [fields]                      # optional: structured records via CSS selectors
//! title = { selector = "h1" }
//! tags  = { selector = ".tag", all = true }
//! ```

mod extract;
mod fetch;

pub use extract::{extract_page, extract_records, FieldSpec, Page};
pub use fetch::{Fetcher, FetcherConfig};

use std::collections::{HashSet, VecDeque};

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A file-configured crawl.
#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
#[serde(default)]
pub struct CrawlSpec {
    pub seeds: Vec<String>,
    pub max_pages: usize,
    pub max_depth: usize,
    /// Only follow links on the seed's host.
    pub same_host: bool,
    /// URL regexes a link must match (any) to be followed. Empty = all.
    pub allow: Vec<String>,
    /// URL regexes that exclude a link.
    pub deny: Vec<String>,
    /// Structured extraction (CSS selectors). Empty = readability text only.
    pub fields: std::collections::BTreeMap<String, FieldSpec>,
    /// Keep only pages whose text contains any of these keywords (case-insensitive). Empty = keep all.
    pub keywords: Vec<String>,
}

impl Default for CrawlSpec {
    fn default() -> Self {
        Self {
            seeds: vec![],
            max_pages: 20,
            max_depth: 1,
            same_host: true,
            allow: vec![],
            deny: vec![r"\.(pdf|zip|gz|png|jpe?g|gif|svg|mp4|mp3|exe|dmg)$".into()],
            fields: Default::default(),
            keywords: vec![],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CrawlResult {
    pub pages: Vec<Page>,
    /// Structured records (one per page) when `fields` is set.
    pub records: Vec<Value>,
    pub skipped_robots: Vec<String>,
    pub errors: Vec<String>,
    pub visited: usize,
}

/// A feed item (RSS/Atom/JSON Feed).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FeedItem {
    pub title: String,
    pub link: String,
    pub summary: String,
    pub published: Option<String>,
    pub authors: Vec<String>,
}

/// Parse RSS/Atom/JSON Feed bytes.
pub fn parse_feed(bytes: &[u8]) -> anyhow::Result<Vec<FeedItem>> {
    let feed = feed_rs::parser::parse(bytes)?;
    Ok(feed
        .entries
        .into_iter()
        .map(|e| FeedItem {
            title: e.title.map(|t| t.content).unwrap_or_default(),
            link: e.links.first().map(|l| l.href.clone()).unwrap_or_default(),
            summary: e
                .summary
                .map(|s| s.content)
                .or_else(|| e.content.and_then(|c| c.body))
                .map(|h| extract::html_to_text(&h))
                .unwrap_or_default(),
            published: e.published.or(e.updated).map(|d| d.to_rfc3339()),
            authors: e.authors.into_iter().map(|a| a.name).collect(),
        })
        .collect())
}

/// Normalise a URL for dedup: drop fragment, trailing slash on path (except root), default ports.
pub fn normalize_url(u: &url::Url) -> String {
    let mut u = u.clone();
    u.set_fragment(None);
    let path = u.path().to_string();
    if path.len() > 1 && path.ends_with('/') {
        u.set_path(path.trim_end_matches('/'));
    }
    u.to_string()
}

/// Run a bounded breadth-first crawl.
pub async fn crawl(fetcher: &Fetcher, spec: &CrawlSpec) -> anyhow::Result<CrawlResult> {
    let allow: Vec<regex::Regex> = spec.allow.iter().map(|r| regex::Regex::new(r)).collect::<Result<_, _>>()?;
    let deny: Vec<regex::Regex> = spec.deny.iter().map(|r| regex::Regex::new(r)).collect::<Result<_, _>>()?;
    let keywords: Vec<String> = spec.keywords.iter().map(|k| k.to_lowercase()).collect();
    let mut queue: VecDeque<(url::Url, usize)> = VecDeque::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut hashes: HashSet<String> = HashSet::new();
    let mut seed_hosts: HashSet<String> = HashSet::new();
    for s in &spec.seeds {
        let u = url::Url::parse(s)?;
        if let Some(h) = u.host_str() {
            seed_hosts.insert(h.to_string());
        }
        if seen.insert(normalize_url(&u)) {
            queue.push_back((u, 0));
        }
    }
    let mut out = CrawlResult { pages: vec![], records: vec![], skipped_robots: vec![], errors: vec![], visited: 0 };
    while let Some((u, depth)) = queue.pop_front() {
        if out.pages.len() >= spec.max_pages {
            break;
        }
        if !fetcher.allowed(&u).await {
            out.skipped_robots.push(u.to_string());
            continue;
        }
        out.visited += 1;
        let html = match fetcher.get_text(&u).await {
            Ok(h) => h,
            Err(e) => {
                out.errors.push(format!("{u}: {e}"));
                continue;
            }
        };
        let page = extract_page(&html, &u);
        if depth < spec.max_depth {
            for link in &page.links {
                let Ok(l) = url::Url::parse(link) else { continue };
                if !matches!(l.scheme(), "http" | "https") {
                    continue;
                }
                if spec.same_host && !l.host_str().map(|h| seed_hosts.contains(h)).unwrap_or(false) {
                    continue;
                }
                let ls = l.as_str();
                if !allow.is_empty() && !allow.iter().any(|r| r.is_match(ls)) {
                    continue;
                }
                if deny.iter().any(|r| r.is_match(ls)) {
                    continue;
                }
                if seen.insert(normalize_url(&l)) {
                    queue.push_back((l, depth + 1));
                }
            }
        }
        if !hashes.insert(page.hash.clone()) {
            continue; // duplicate content under another URL
        }
        if !keywords.is_empty() {
            let lower = format!("{} {}", page.title, page.text).to_lowercase();
            if !keywords.iter().any(|k| lower.contains(k)) {
                continue;
            }
        }
        if !spec.fields.is_empty() {
            let mut rec = extract_records(&html, &spec.fields);
            if let Value::Object(m) = &mut rec {
                m.insert("$url".into(), Value::String(page.url.clone()));
            }
            out.records.push(rec);
        }
        out.pages.push(page);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{response::Html, routing::get, Router};
    use std::net::SocketAddr;

    async fn site() -> SocketAddr {
        let app = Router::new()
            .route("/robots.txt", get(|| async { "User-agent: *\nDisallow: /private\n" }))
            .route("/", get(|| async { Html(r#"<html><head><title>Home</title></head><body>
                <nav><a href="/about">About</a></nav>
                <main><h1>Welcome</h1><p>Rust scraping engines are polite and fast. They honour robots files.</p>
                <a href="/blog/one">One</a> <a href="/blog/two#frag">Two</a> <a href="/private/secret">Secret</a>
                <a href="https://elsewhere.example/x">Ext</a> <a href="/file.pdf">PDF</a></main>
                <footer>copyright</footer></body></html>"#) }))
            .route("/about", get(|| async { Html("<html><head><title>About</title></head><body><p>About us page with enough words to count.</p></body></html>") }))
            .route("/blog/one", get(|| async { Html(r#"<html><head><title>Post One</title><meta name="description" content="first"></head>
                <body><article><h1>Post One</h1><p class="lead">Debate agents argue both sides of a question.</p><span class="tag">ai</span><span class="tag">debate</span></article></body></html>"#) }))
            .route("/blog/two", get(|| async { Html("<html><head><title>Post Two</title></head><body><article><h1>Post Two</h1><p>Scraper agents gather evidence for debates.</p><span class=\"tag\">scrape</span></article></body></html>") }))
            .route("/private/secret", get(|| async { Html("<p>should never be fetched</p>") }))
            .route("/feed.xml", get(|| async { r#"<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
                <item><title>Item A</title><link>http://x/a</link><description>&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;</description><pubDate>Mon, 26 Oct 2026 10:00:00 GMT</pubDate></item>
                </channel></rss>"# }));
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = l.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
        addr
    }

    fn fetcher() -> Fetcher {
        Fetcher::new(FetcherConfig { min_delay_ms: 0, ..Default::default() })
    }

    #[tokio::test]
    async fn crawl_respects_robots_scope_and_dedup() {
        let addr = site().await;
        let spec = CrawlSpec { seeds: vec![format!("http://{addr}/")], max_pages: 10, max_depth: 1, ..Default::default() };
        let r = crawl(&fetcher(), &spec).await.unwrap();
        let titles: Vec<&str> = r.pages.iter().map(|p| p.title.as_str()).collect();
        assert!(titles.contains(&"Home") && titles.contains(&"Post One") && titles.contains(&"Post Two"), "{titles:?}");
        assert!(r.skipped_robots.iter().any(|u| u.contains("/private/")), "{:?}", r.skipped_robots);
        assert!(!r.pages.iter().any(|p| p.url.contains("elsewhere") || p.url.ends_with(".pdf")));
    }

    #[tokio::test]
    async fn allow_rules_fields_and_keywords() {
        let addr = site().await;
        let mut fields = std::collections::BTreeMap::new();
        fields.insert("headline".to_string(), FieldSpec { selector: "h1".into(), attr: None, all: false });
        fields.insert("tags".to_string(), FieldSpec { selector: ".tag".into(), attr: None, all: true });
        let spec = CrawlSpec {
            seeds: vec![format!("http://{addr}/")],
            max_depth: 1,
            allow: vec!["/blog/".into()],
            keywords: vec!["debate".into()],
            fields,
            ..Default::default()
        };
        let r = crawl(&fetcher(), &spec).await.unwrap();
        // home page has no "debate" keyword; both posts do.
        assert_eq!(r.pages.len(), 2, "{:?}", r.pages.iter().map(|p| &p.title).collect::<Vec<_>>());
        let one = r.records.iter().find(|x| x["headline"] == "Post One").unwrap();
        assert_eq!(one["tags"], serde_json::json!(["ai", "debate"]));
    }

    #[tokio::test]
    async fn feeds_parse() {
        let addr = site().await;
        let bytes = fetcher().get_bytes(&url::Url::parse(&format!("http://{addr}/feed.xml")).unwrap()).await.unwrap();
        let items = parse_feed(&bytes).unwrap();
        assert_eq!(items[0].title, "Item A");
        assert_eq!(items[0].summary, "Hello world");
        assert!(items[0].published.as_deref().unwrap().starts_with("2026-10-26"));
    }

    #[test]
    fn url_normalization() {
        let u = url::Url::parse("https://a.com/x/#top").unwrap();
        assert_eq!(normalize_url(&u), "https://a.com/x");
    }
}
