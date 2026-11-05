import * as kit from "@sim/brush-kit";
import type { BrushModule, StrokeShape } from "@sim/brush-kit";
import type { ActiveWorldBuilderTool } from "./scene-state";

export interface BrushReaction {
  readonly with: string;
  readonly make: string;
}

export interface BrushPreset {
  readonly id: string;
  readonly label: string;
  readonly values: Readonly<Record<string, unknown>>;
}

export interface RuntimeBrushProfile {
  readonly id: string;
  readonly family: string;
  readonly source: string;
  readonly label: string;
  readonly shape?: StrokeShape;
  readonly fills?: string;
  readonly reactions: readonly BrushReaction[];
  readonly defaults: Readonly<Record<string, unknown>>;
  readonly presets: readonly BrushPreset[];
  readonly spacing: number;
}

export interface LoadedCatalogBrush {
  readonly id: string;
  readonly data?: unknown;
  readonly profile?: RuntimeBrushProfile;
  readonly error?: string;
}

interface BrushSource {
  readonly id: string;
  readonly family: string;
  readonly source: string;
  readonly profileUrl: string;
  readonly moduleUrl: string;
  readonly files: readonly string[];
}

interface LoadedBrush {
  readonly profile: RuntimeBrushProfile;
  readonly module: BrushModule;
}

type PreparedBrush =
  | {
      readonly ok: true;
      readonly source: BrushSource;
      readonly data: unknown;
      readonly profile: RuntimeBrushProfile;
      readonly code: readonly { readonly url: string; readonly compiled: string }[];
    }
  | { readonly ok: false; readonly source?: BrushSource; readonly id: string; readonly error: string };

const brushes = new Map<string, LoadedBrush>();

export function parseJsoncText(text: string): unknown {
  let clean = "";
  let quoted = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    const next = text[i + 1];
    if (lineComment) {
      if (char === "\n" || char === "\r") { lineComment = false; clean += char; }
      continue;
    }
    if (blockComment) {
      if (char === "*" && next === "/") { blockComment = false; i++; clean += " "; }
      else if (char === "\n" || char === "\r") clean += char;
      continue;
    }
    if (quoted) {
      clean += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') { quoted = true; clean += char; }
    else if (char === "/" && next === "/") { lineComment = true; i++; clean += " "; }
    else if (char === "/" && next === "*") { blockComment = true; i++; clean += " "; }
    else clean += char;
  }
  if (blockComment) throw new Error("Unterminated JSONC block comment");
  let withoutTrailingCommas = "";
  quoted = false;
  escaped = false;
  for (let i = 0; i < clean.length; i++) {
    const char = clean[i]!;
    if (quoted) {
      withoutTrailingCommas += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') {
      quoted = true;
      withoutTrailingCommas += char;
    } else if (char === "," && /^\s*[}\]]/.test(clean.slice(i + 1))) {
      continue;
    } else withoutTrailingCommas += char;
  }
  return JSON.parse(withoutTrailingCommas);
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function sourceOf(catalogUrl: string, entry: Readonly<Record<string, unknown>>): BrushSource {
  const path = typeof entry.path === "string" ? entry.path.trim().replace(/\\/g, "/") : "";
  if (!path) throw new Error("Brush catalog entry needs a path");
  const origin = typeof location === "undefined" ? "http://localhost/" : location.href;
  const catalog = new URL(catalogUrl, origin);
  const pathType = entry.pathType;
  const resolved = pathType === "remote"
    ? new URL(path, catalog)
    : pathType === "full"
      ? new URL(path.startsWith("/") ? path : `/${path}`, catalog)
      : new URL(path.replace(/^\/+/, ""), catalog);
  const directProfile = resolved.pathname.toLowerCase().endsWith(".jsonc");
  const directory = directProfile ? new URL(".", resolved) : new URL(`${resolved.href.replace(/\/+$/, "")}/`);
  const listed = Array.isArray(entry.files) ? entry.files.filter((file): file is string => typeof file === "string") : [];
  const profileFile = listed.find((file) => file.toLowerCase().endsWith(".jsonc")) ?? "brush.jsonc";
  const moduleFile = listed.find((file) => /(?:^|\/)brush\.ts$/i.test(file)) ?? "brush.ts";
  const files = [...new Set([...listed.filter((file) => /\.tsx?$/i.test(file)), moduleFile])];
  const pathParts = directory.pathname.split("/").filter(Boolean);
  const family = typeof entry.id === "string" && entry.id.trim()
    ? entry.id.trim()
    : decodeURIComponent(pathParts.at(-1) ?? "");
  if (!family) throw new Error(`Cannot determine brush id from ${path}`);
  return {
    id: directory.href,
    family,
    source: catalog.href,
    profileUrl: directProfile ? resolved.href : new URL(profileFile, directory).href,
    moduleUrl: new URL(moduleFile, directory).href,
    files: files.map((file) => new URL(file.replace(/\\/g, "/"), directory).href),
  };
}

function profileOf(source: BrushSource, value: unknown): RuntimeBrushProfile {
  const data = recordOf(value);
  if (!data || typeof data.label !== "string" || !data.label.trim()) throw new Error("Brush profile needs a label");
  const shape = data.shape === "point" || data.shape === "area" || data.shape === "polyline" ? data.shape : undefined;
  const fills = typeof data.fills === "string" && data.fills.trim() ? data.fills.trim() : undefined;
  if (!shape && !fills) throw new Error("Brush profile needs a valid shape or fills type");
  const defaults: Record<string, unknown> = {};
  for (const [key, tunable] of Object.entries(recordOf(data.tunables) ?? {})) {
    const field = recordOf(tunable);
    if (field && Object.prototype.hasOwnProperty.call(field, "default")) defaults[key] = field.default;
  }
  const reactions = (Array.isArray(data.reactions) ? data.reactions : []).map((value) => {
    const reaction = recordOf(value);
    if (!reaction || typeof reaction.with !== "string" || typeof reaction.make !== "string") {
      throw new Error("Brush reaction needs with and make");
    }
    return { with: reaction.with, make: reaction.make };
  });
  const presets = (Array.isArray(data.presets) ? data.presets : []).map((value) => {
    const preset = recordOf(value);
    const values = recordOf(preset?.values);
    if (!preset || typeof preset.id !== "string" || typeof preset.label !== "string" || !values) {
      throw new Error("Brush preset needs an id, label and values");
    }
    return { id: preset.id, label: preset.label, values };
  });
  if (data.spacing !== undefined && (typeof data.spacing !== "number" || !Number.isFinite(data.spacing) || data.spacing <= 0)) {
    throw new Error("Brush spacing must be a positive number");
  }
  return {
    id: source.id,
    family: source.family,
    source: source.source,
    label: data.label,
    ...(shape ? { shape } : {}),
    ...(fills ? { fills } : {}),
    reactions,
    defaults,
    presets,
    spacing: typeof data.spacing === "number" ? data.spacing : 0.5,
  };
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Compiles the files declared by a collection before running any entry, so relative imports between brushes
 * work regardless of catalog order. As in the legacy editor, collection code is trusted project code.
 */
export async function loadCatalogBrushes(
  catalogUrl: string,
  entries: readonly Readonly<Record<string, unknown>>[],
): Promise<readonly LoadedCatalogBrush[]> {
  const { transform } = await import("sucrase");
  const compiled = new Map<string, string>();
  const sourceResults = await Promise.all(entries.map(async (entry, index): Promise<PreparedBrush> => {
    let source: BrushSource | undefined;
    try {
      source = sourceOf(catalogUrl, entry);
      const current = source;
      const [profileText, ...scripts] = await Promise.all([
        fetchText(current.profileUrl),
        ...current.files.map(fetchText),
      ]);
      const data = parseJsoncText(profileText!);
      const profile = profileOf(current, data);
      const code = current.files.map((url, i) => ({
        url,
        compiled: transform(scripts[i]!, { transforms: url.toLowerCase().endsWith(".tsx") ? ["typescript", "jsx", "imports"] : ["typescript", "imports"] }).code,
      }));
      return { ok: true, source: current, data, profile, code };
    } catch (error) {
      return { ok: false, ...(source ? { source } : {}), error: errorText(error), id: source?.id ?? `${catalogUrl}#${index}` };
    }
  }));
  for (const result of sourceResults) {
    if (result.ok) {
      for (const file of result.code) compiled.set(file.url, file.compiled);
    }
    if (result.source) brushes.delete(result.source.id);
  }
  const familyPaths = new Map(sourceResults.flatMap((result) =>
    result.source ? [[result.source.family, result.source.moduleUrl] as const] : [],
  ));
  const running = new Map<string, Record<string, unknown>>();
  const run = (url: string): Record<string, unknown> => {
    const cached = running.get(url);
    if (cached) return cached;
    const code = compiled.get(url);
    if (code === undefined) throw new Error(`Brush file is not declared or could not be loaded: ${url}`);
    const exports: Record<string, unknown> = {};
    running.set(url, exports);
    const require = (specifier: string): object => {
      if (specifier === "@sim/brush-kit") return kit;
      if (specifier.startsWith("@sim/brushes/")) {
        const family = specifier.slice("@sim/brushes/".length);
        const path = familyPaths.get(family);
        if (path) return run(path);
        throw new Error(`Brush import not found in collection: ${specifier}`);
      }
      if (specifier.startsWith("./") || specifier.startsWith("../")) {
        const resolved = new URL(specifier, url);
        if (!/\.tsx?$/i.test(resolved.pathname)) resolved.pathname += ".ts";
        return run(resolved.href);
      }
      throw new Error(`Unsupported brush import: ${specifier}`);
    };
    try {
      new Function("exports", "require", "module", code)(exports, require, { exports });
    } catch (error) {
      running.delete(url);
      throw new Error(`${url}: ${errorText(error)}`);
    }
    return exports;
  };
  return sourceResults.map((result): LoadedCatalogBrush => {
    if (!result.ok) return { id: result.id, error: result.error };
    try {
      const module = run(result.source.moduleUrl) as BrushModule;
      if (result.profile.fills && typeof module.fill !== "function") throw new Error("Socket filler must export fill()");
      if (!result.profile.fills && typeof module.generate !== "function") throw new Error("Drawable brush must export generate()");
      brushes.set(result.source.id, { profile: result.profile, module });
      return { id: result.source.id, data: result.data, profile: result.profile };
    } catch (error) {
      return { id: result.source.id, data: result.data, error: errorText(error) };
    }
  });
}

export function resolveBrushId(tool: ActiveWorldBuilderTool | undefined): string | undefined {
  return tool?.runtimeId && brushes.has(tool.runtimeId) ? tool.runtimeId : undefined;
}

export function getBrushModule(id: string): BrushModule | undefined {
  return brushes.get(id)?.module;
}

export function getBrushProfile(id: string): RuntimeBrushProfile | undefined {
  return brushes.get(id)?.profile;
}

export function mergeBrushParams(id: string, tunables: Readonly<Record<string, unknown>>, variant = ""): Readonly<Record<string, unknown>> {
  const profile = getBrushProfile(id);
  const preset = profile?.presets.find((candidate) => candidate.id === variant) ?? profile?.presets[0];
  return { ...profile?.defaults, ...preset?.values, ...tunables };
}

export function getFillers(fillType: string, family: string): readonly { id: string; module: BrushModule }[] {
  const source = getBrushProfile(family)?.source;
  const matches = [...brushes.values()].filter((brush) => brush.profile.fills?.toLowerCase() === fillType.toLowerCase());
  const filler = matches.filter((brush) => brush.profile.source === source).at(-1) ?? matches.at(-1);
  return filler ? [{ id: filler.profile.id, module: filler.module }] : [];
}
