// Ladder rung 1 — design tokens (DTCG 2025.10 shape) resolved at runtime into CSS custom
// properties, so themes hot-reload from plain JSON files without a build step.

import neon from "../themes/neon.tokens.json";
import paper from "../themes/paper.tokens.json";
import synth from "../themes/synth.tokens.json";
import dawn from "../themes/dawn.tokens.json";

export type TokenTree = { [k: string]: TokenTree | string | number | undefined };

export const builtinThemes: Record<string, TokenTree> = { neon, paper, synth, dawn } as Record<string, TokenTree>;

function isToken(node: unknown): node is { $value: unknown } {
  return typeof node === "object" && node !== null && "$value" in node;
}

/** Deep-merge `over` onto `base` (objects merge, tokens replace). */
export function mergeTokens(base: TokenTree, over: TokenTree): TokenTree {
  const out: TokenTree = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    if (v && typeof v === "object" && !isToken(v) && b && typeof b === "object" && !isToken(b)) {
      out[k] = mergeTokens(b as TokenTree, v as TokenTree);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export type ColorMode = "light" | "dark";

/** A theme's declared mode (`$mode`), falling back to a luminance check of its background. */
export function themeMode(name: string, registry: Record<string, TokenTree> = builtinThemes): ColorMode {
  const t = registry[name];
  if (!t) return "dark";
  const m = t["$mode"];
  if (m === "light" || m === "dark") return m;
  return isLight(flatten(resolveExtends(t, registry))["color.bg"]) ? "light" : "dark";
}

/** The same theme family in the other mode (`$pair`), or the first built-in theme of that mode. */
export function themeForMode(name: string, mode: ColorMode, registry: Record<string, TokenTree> = builtinThemes): string {
  if (themeMode(name, registry) === mode) return name;
  const pair = registry[name]?.["$pair"];
  if (typeof pair === "string" && registry[pair] && themeMode(pair, registry) === mode) return pair;
  return Object.keys(registry).find((k) => themeMode(k, registry) === mode) ?? name;
}

/** Resolve `$extends` against a theme registry. */
export function resolveExtends(theme: TokenTree, registry: Record<string, TokenTree> = builtinThemes, depth = 0): TokenTree {
  const parent = theme["$extends"];
  if (typeof parent === "string" && registry[parent] && depth < 8) {
    return mergeTokens(resolveExtends(registry[parent], registry, depth + 1), theme);
  }
  return theme;
}

/** Flatten to `{ "color.bg": "#000", ... }` with `{alias}` references resolved. */
export function flatten(theme: TokenTree): Record<string, string> {
  const flat: Record<string, string> = {};
  const walk = (node: TokenTree, path: string[]) => {
    for (const [k, v] of Object.entries(node)) {
      if (k.startsWith("$")) continue;
      if (isToken(v)) flat[[...path, k].join(".")] = String((v as { $value: unknown }).$value);
      else if (v && typeof v === "object") walk(v as TokenTree, [...path, k]);
    }
  };
  walk(theme, []);
  const resolve = (val: string, seen: Set<string>): string =>
    val.replace(/\{([^}]+)\}/g, (m, ref: string) => {
      if (seen.has(ref) || !(ref in flat)) return m;
      return resolve(flat[ref], new Set([...seen, ref]));
    });
  for (const k of Object.keys(flat)) flat[k] = resolve(flat[k], new Set([k]));
  return flat;
}

/** `color.bg` -> `--sim-color-bg` */
export const cssVarName = (key: string) => `--sim-${key.replace(/\./g, "-")}`;

export function toCss(theme: TokenTree, selector = ":root"): string {
  const flat = flatten(resolveExtends(theme));
  return `${selector}{${Object.entries(flat).map(([k, v]) => `${cssVarName(k)}:${v}`).join(";")}}`;
}

/** Apply a theme (name or token tree) to the document. Returns the flattened tokens. */
export function applyTheme(theme: string | TokenTree, registry: Record<string, TokenTree> = builtinThemes): Record<string, string> {
  const tree = typeof theme === "string" ? registry[theme] ?? registry.neon : theme;
  const flat = flatten(resolveExtends(tree, registry));
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(flat)) root.style.setProperty(cssVarName(k), v);
    root.dataset.theme = typeof theme === "string" ? theme : "custom";
    root.style.colorScheme = isLight(flat["color.bg"]) ? "light" : "dark";
  }
  return flat;
}

function isLight(color: string | undefined): boolean {
  const m = color?.match(/^#([0-9a-f]{6})$/i);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140;
}
