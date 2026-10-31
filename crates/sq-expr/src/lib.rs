//! Ladder rung 4 — expressions.
//!
//! Every config file may contain computed values, conditions and `when` clauses. They are written
//! in the ZEN expression language (GoRules, MIT) because the *same Rust core* also runs in the
//! browser as wasm, so the GUI and the server evaluate identically. The engine sits behind the
//! [`ExprEngine`] trait so it can be swapped (CEL is the fallback candidate).
//!
//! ```text
//! damage = "weapon.dmg * 1.4 * (1 + caster.str / 200)"
//! when   = "caster.state != 'stunned' and caster.weapon.type == 'axe'"
//! title  = "Report for {{ user.name }} ({{ len(items) }} items)"     // template
//! ```

use serde_json::Value;

pub trait ExprEngine: Send + Sync {
    /// Evaluate an expression against a JSON context.
    fn eval(&self, expr: &str, ctx: &Value) -> anyhow::Result<Value>;

    /// Evaluate and coerce to bool (null/false/0/""/[] are false).
    fn test(&self, expr: &str, ctx: &Value) -> anyhow::Result<bool> {
        Ok(truthy(&self.eval(expr, ctx)?))
    }

    /// Validate syntax without evaluating.
    fn check(&self, expr: &str) -> anyhow::Result<()>;
}

/// ZEN expression engine.
#[derive(Default, Clone, Copy)]
pub struct Zen;

impl ExprEngine for Zen {
    fn eval(&self, expr: &str, ctx: &Value) -> anyhow::Result<Value> {
        let ctx = if ctx.is_object() { ctx.clone() } else { serde_json::json!({ "$": ctx }) };
        let out = zen_expression::evaluate_expression(expr, ctx.into())
            .map_err(|e| anyhow::anyhow!("expression `{expr}` failed: {e:?}"))?;
        Ok(normalize_numbers(Value::from(out)))
    }

    fn check(&self, expr: &str) -> anyhow::Result<()> {
        zen_expression::compile_expression(expr).map(|_| ()).map_err(|e| anyhow::anyhow!("invalid expression `{expr}`: {e:?}"))
    }
}

/// The default engine used across the kernel.
pub fn engine() -> Zen {
    Zen
}

pub fn eval(expr: &str, ctx: &Value) -> anyhow::Result<Value> {
    Zen.eval(expr, ctx)
}

pub fn test(expr: &str, ctx: &Value) -> anyhow::Result<bool> {
    Zen.test(expr, ctx)
}

/// JS-like truthiness.
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0).unwrap_or(true),
        Value::String(s) => !s.is_empty(),
        Value::Array(a) => !a.is_empty(),
        Value::Object(_) => true,
    }
}

/// Render `{{ expr }}` placeholders inside a string. A string that is *only* one placeholder
/// returns the raw value (so numbers stay numbers).
pub fn render(template: &str, ctx: &Value) -> anyhow::Result<Value> {
    let trimmed = template.trim();
    if trimmed.starts_with("{{") && trimmed.ends_with("}}") && trimmed.matches("{{").count() == 1 {
        return eval(trimmed[2..trimmed.len() - 2].trim(), ctx);
    }
    let mut out = String::new();
    let mut rest = template;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        let end = after.find("}}").ok_or_else(|| anyhow::anyhow!("unclosed `{{{{` in template"))?;
        let v = eval(after[..end].trim(), ctx)?;
        match v {
            Value::String(s) => out.push_str(&s),
            other => out.push_str(&other.to_string()),
        }
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    Ok(Value::String(out))
}

/// Recursively render every string in a JSON tree.
pub fn render_value(v: &Value, ctx: &Value) -> anyhow::Result<Value> {
    Ok(match v {
        Value::String(s) if s.contains("{{") => render(s, ctx)?,
        Value::Array(a) => Value::Array(a.iter().map(|x| render_value(x, ctx)).collect::<anyhow::Result<_>>()?),
        Value::Object(m) => {
            let mut o = serde_json::Map::new();
            for (k, x) in m {
                o.insert(k.clone(), render_value(x, ctx)?);
            }
            Value::Object(o)
        }
        other => other.clone(),
    })
}

/// ZEN numbers are decimals; turn integral results back into JSON integers.
fn normalize_numbers(v: Value) -> Value {
    match v {
        Value::Number(n) => {
            if let Some(f) = n.as_f64() {
                if f.fract() == 0.0 && f.abs() < 9.0e15 {
                    return Value::from(f as i64);
                }
            }
            Value::Number(n)
        }
        Value::Array(a) => Value::Array(a.into_iter().map(normalize_numbers).collect()),
        Value::Object(m) => Value::Object(m.into_iter().map(|(k, v)| (k, normalize_numbers(v))).collect()),
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn arithmetic_and_paths() {
        let ctx = json!({"weapon": {"dmg": 10}, "caster": {"str": 100}});
        assert_eq!(eval("weapon.dmg * 2", &ctx).unwrap(), json!(20));
        let v = eval("weapon.dmg * 1.5 * (1 + caster.str / 200)", &ctx).unwrap();
        assert!((v.as_f64().unwrap() - 22.5).abs() < 1e-9);
    }

    #[test]
    fn conditions() {
        let ctx = json!({"caster": {"state": "ok", "weapon": {"type": "axe"}}, "items": [1, 2, 3]});
        assert!(test("caster.state != 'stunned' and caster.weapon.type == 'axe'", &ctx).unwrap());
        assert!(test("len(items) > 2", &ctx).unwrap());
        assert!(!test("caster.state == 'stunned'", &ctx).unwrap());
    }

    #[test]
    fn templates() {
        let ctx = json!({"user": {"name": "Ana"}, "items": [1, 2], "n": 5});
        assert_eq!(render("Hi {{ user.name }} ({{ len(items) }})", &ctx).unwrap(), json!("Hi Ana (2)"));
        assert_eq!(render("{{ n * 2 }}", &ctx).unwrap(), json!(10));
        let tree = render_value(&json!({"a": ["{{ n }}", "x"], "b": "plain"}), &ctx).unwrap();
        assert_eq!(tree, json!({"a": [5, "x"], "b": "plain"}));
    }

    #[test]
    fn syntax_check() {
        assert!(Zen.check("a + b").is_ok());
        assert!(Zen.check("a + (").is_err());
    }

    #[test]
    fn truthiness() {
        assert!(!truthy(&json!(0)));
        assert!(!truthy(&json!("")));
        assert!(truthy(&json!([1])));
    }
}
