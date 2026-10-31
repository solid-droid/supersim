//! Content extraction: a readability-style main-text picker plus CSS-selector records.

use schemars::JsonSchema;
use scraper::{ElementRef, Html, Selector};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Page {
    pub url: String,
    pub title: String,
    pub description: String,
    /// Main text (boilerplate removed), paragraphs separated by blank lines.
    pub text: String,
    pub headings: Vec<String>,
    pub links: Vec<String>,
    pub published: Option<String>,
    pub word_count: usize,
    pub hash: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
pub struct FieldSpec {
    pub selector: String,
    /// Attribute to read instead of text (e.g. `href`, `content`, `src`).
    #[serde(default)]
    pub attr: Option<String>,
    /// Collect all matches as an array.
    #[serde(default)]
    pub all: bool,
}

fn sel(s: &str) -> Selector {
    Selector::parse(s).unwrap_or_else(|_| Selector::parse("__never__").unwrap())
}

fn text_of(el: ElementRef) -> String {
    el.text().collect::<Vec<_>>().join(" ").split_whitespace().collect::<Vec<_>>().join(" ")
}

const BOILERPLATE: &[&str] = &["script", "style", "noscript", "nav", "footer", "header", "aside", "form", "svg", "iframe", "button"];

fn is_boilerplate(el: &ElementRef) -> bool {
    el.ancestors().filter_map(ElementRef::wrap).chain(std::iter::once(*el)).any(|a| {
        let name = a.value().name();
        if BOILERPLATE.contains(&name) {
            return true;
        }
        let cls = format!("{} {}", a.value().attr("class").unwrap_or(""), a.value().attr("id").unwrap_or("")).to_lowercase();
        ["cookie", "sidebar", "advert", "promo", "newsletter", "share", "comment"].iter().any(|k| cls.contains(k))
    })
}

/// Convert an HTML fragment to plain text.
pub fn html_to_text(html: &str) -> String {
    let doc = Html::parse_fragment(html);
    doc.root_element().text().collect::<Vec<_>>().join(" ").split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn extract_page(html: &str, base: &url::Url) -> Page {
    let doc = Html::parse_document(html);
    let title = doc
        .select(&sel("meta[property='og:title']"))
        .next()
        .and_then(|m| m.value().attr("content").map(str::to_string))
        .or_else(|| doc.select(&sel("title")).next().map(text_of))
        .unwrap_or_default()
        .trim()
        .to_string();
    let description = doc
        .select(&sel("meta[name='description'], meta[property='og:description']"))
        .next()
        .and_then(|m| m.value().attr("content"))
        .unwrap_or("")
        .trim()
        .to_string();
    let published = doc
        .select(&sel("meta[property='article:published_time'], time[datetime]"))
        .next()
        .and_then(|m| m.value().attr("content").or_else(|| m.value().attr("datetime")))
        .map(str::to_string);

    // Readability-lite: pick the container with the most paragraph text, else all non-boilerplate blocks.
    let block = sel("p, li, blockquote, pre, h2, h3, td");
    let mut best: Option<(usize, ElementRef)> = None;
    for cand in doc.select(&sel("article, main, [role='main'], .content, .post, .entry, #content, section, div")) {
        if is_boilerplate(&cand) {
            continue;
        }
        let score: usize = cand.select(&sel("p")).filter(|p| !is_boilerplate(p)).map(|p| text_of(p).len()).sum();
        if best.map(|(s, _)| score > s).unwrap_or(score > 0) {
            best = Some((score, cand));
        }
    }
    let paragraphs: Vec<String> = match best {
        Some((_, root)) => root.select(&block).filter(|e| !is_boilerplate(e)).map(text_of).filter(|t| !t.is_empty()).collect(),
        None => doc.select(&block).filter(|e| !is_boilerplate(e)).map(text_of).filter(|t| !t.is_empty()).collect(),
    };
    let mut paragraphs = paragraphs;
    paragraphs.dedup();
    let text = paragraphs.join("\n\n");
    let headings = doc.select(&sel("h1, h2, h3")).filter(|e| !is_boilerplate(e)).map(text_of).filter(|t| !t.is_empty()).collect();
    let mut links: Vec<String> = doc
        .select(&sel("a[href]"))
        .filter_map(|a| a.value().attr("href"))
        .filter_map(|h| base.join(h).ok())
        .map(|mut u| {
            u.set_fragment(None);
            u.to_string()
        })
        .collect();
    links.sort();
    links.dedup();
    let word_count = text.split_whitespace().count();
    Page {
        url: base.to_string(),
        hash: sq_core::content_hash(text.as_bytes()),
        title,
        description,
        text,
        headings,
        links,
        published,
        word_count,
    }
}

/// Structured extraction with CSS selectors.
pub fn extract_records(html: &str, fields: &std::collections::BTreeMap<String, FieldSpec>) -> Value {
    let doc = Html::parse_document(html);
    let mut out = Map::new();
    for (name, f) in fields {
        let s = sel(&f.selector);
        let read = |e: ElementRef| -> String {
            match &f.attr {
                Some(a) => e.value().attr(a).unwrap_or("").to_string(),
                None => text_of(e),
            }
        };
        let v = if f.all {
            Value::Array(doc.select(&s).map(read).map(Value::String).collect())
        } else {
            doc.select(&s).next().map(read).map(Value::String).unwrap_or(Value::Null)
        };
        out.insert(name.clone(), v);
    }
    Value::Object(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_main_content_and_drops_boilerplate() {
        let html = r#"<html><head><title>T</title><meta name="description" content="D"></head><body>
            <nav><p>Menu menu menu menu menu</p></nav>
            <div class="sidebar"><p>Buy now buy now buy now buy now</p></div>
            <article><h1>Head</h1><p>The real story is about polite crawlers.</p><p>Second paragraph here.</p></article>
            <footer><p>Footer junk text that is long enough</p></footer></body></html>"#;
        let p = extract_page(html, &url::Url::parse("https://x.com/a").unwrap());
        assert_eq!(p.title, "T");
        assert_eq!(p.description, "D");
        assert!(p.text.contains("polite crawlers"));
        assert!(!p.text.contains("Menu") && !p.text.contains("Buy now") && !p.text.contains("Footer"), "{}", p.text);
        assert_eq!(p.headings, vec!["Head"]);
    }

    #[test]
    fn resolves_links() {
        let p = extract_page(r#"<a href="/b#x">b</a><a href="https://y.com">y</a>"#, &url::Url::parse("https://x.com/a/").unwrap());
        assert_eq!(p.links, vec!["https://x.com/b", "https://y.com/"]);
    }
}
