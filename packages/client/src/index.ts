// Framework-free client for sim-server (the local hub). Works in the browser, Tauri webviews,
// Node/Bun and tests. Every app talks to the hub only through commands + events.

import { AppProvider, type ProvidedSpec, type ProvideHandler, type ProviderOptions } from "./provider";
export { AppProvider, type ProvidedSpec, type ProvideHandler, type ProviderOptions } from "./provider";

export interface CommandSpec {
  id: string;
  title: string;
  description: string;
  args_schema: JsonSchema;
  deterministic: boolean;
  mutates: boolean;
}

export type JsonSchema = {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  description?: string;
  minimum?: number;
  maximum?: number;
  default?: unknown;
  [k: string]: unknown;
};

export interface SimEvent<T = any> {
  id: string;
  ts: string;
  topic: string;
  payload: T;
}

export interface Health {
  ok: boolean;
  name: string;
  version: string;
  workspace: string;
  mode: string;
  modules: string[];
  commands: number;
}

export class SimError extends Error {
  constructor(message: string, public status: number, public command: string) {
    super(message);
  }
}

type Listener = (e: SimEvent) => void;

export type SqEvent<T = any> = SimEvent<T>;
export const SqError = SimError;
export type SqError = SimError;
export const SqClient = SimClient;
export type SqClient = SimClient;

/** Default hub URL: `?hub=` query param, then localStorage, then same-origin when served by the hub, else :7700. */
export function defaultHubUrl(): string {
  if (typeof window === "undefined") return "http://127.0.0.1:7700";
  const q = new URLSearchParams(window.location.search).get("hub");
  if (q) return q.replace(/\/$/, "");
  const saved = window.localStorage?.getItem("sim.hub") ?? window.localStorage?.getItem("sq.hub");
  if (saved) return saved;
  if (window.location.pathname.startsWith("/apps/")) return window.location.origin;
  return "http://127.0.0.1:7700";
}

export class SimClient {
  private listeners = new Set<{ patterns: string[]; fn: Listener }>();
  private ws: WebSocket | null = null;
  private wsRetry = 0;
  private closed = false;
  private statusListeners = new Set<(online: boolean) => void>();
  public online = false;

  constructor(public baseUrl: string = defaultHubUrl(), private caller = "gui", private fetchImpl: typeof fetch = (...a) => fetch(...a)) {}

  setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/$/, "");
    if (typeof window !== "undefined") window.localStorage?.setItem("sim.hub", this.baseUrl);
    this.ws?.close();
  }

  async health(): Promise<Health> {
    const r = await this.fetchImpl(`${this.baseUrl}/api/health`);
    if (!r.ok) throw new SimError(`health ${r.status}`, r.status, "health");
    return r.json();
  }

  async commands(): Promise<CommandSpec[]> {
    const r = await this.fetchImpl(`${this.baseUrl}/api/commands`);
    return r.json();
  }

  /** Invoke a kernel command. */
  async call<T = any>(id: string, args: Record<string, unknown> = {}): Promise<T> {
    const r = await this.fetchImpl(`${this.baseUrl}/api/commands/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-sim-caller": this.caller },
      body: JSON.stringify(args),
    });
    const body = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
    if (!r.ok) throw new SimError(body.error ?? `HTTP ${r.status}`, r.status, id);
    return body.result as T;
  }

  /** Subscribe to events matching dotted patterns (`hoop.*`, `note.**`). Returns an unsubscribe fn. */
  on(patterns: string | string[], fn: Listener): () => void {
    const entry = { patterns: Array.isArray(patterns) ? patterns : [patterns], fn };
    this.listeners.add(entry);
    this.ensureSocket();
    return () => this.listeners.delete(entry);
  }

  /** Provide app commands to the hub (they become MCP tools); calls arrive at `handler`. Close the returned provider to withdraw them. */
  provide(app: string, specs: ProvidedSpec[], handler: ProvideHandler, opts?: ProviderOptions): AppProvider {
    return new AppProvider(this.baseUrl, app, specs, handler, opts);
  }

  onStatus(fn: (online: boolean) => void): () => void {
    this.statusListeners.add(fn);
    fn(this.online);
    return () => this.statusListeners.delete(fn);
  }

  close() {
    this.closed = true;
    this.ws?.close();
  }

  private setOnline(v: boolean) {
    if (this.online === v) return;
    this.online = v;
    this.statusListeners.forEach((f) => f(v));
  }

  private ensureSocket() {
    if (this.ws || this.closed || typeof WebSocket === "undefined") return;
    const url = this.baseUrl.replace(/^http/, "ws") + "/api/events?topics=**";
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.wsRetry = 0;
      this.setOnline(true);
    };
    ws.onmessage = (m) => {
      try {
        const e = JSON.parse(typeof m.data === "string" ? m.data : "") as SimEvent;
        for (const l of this.listeners) if (l.patterns.some((p) => topicMatches(p, e.topic))) l.fn(e);
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = () => {
      this.ws = null;
      this.setOnline(false);
      if (this.closed) return;
      const delay = Math.min(10_000, 500 * 2 ** this.wsRetry++);
      setTimeout(() => this.ensureSocket(), delay);
    };
    ws.onerror = () => ws.close();
  }
}

/** `*` matches one segment, trailing `**` matches the rest (same semantics as the Rust kernel). */
export function topicMatches(pattern: string, topic: string): boolean {
  const p = pattern.split(".");
  const t = topic.split(".");
  for (let i = 0; i < p.length; i++) {
    if (p[i] === "**") return true;
    if (i >= t.length) return false;
    if (p[i] !== "*" && p[i] !== t[i]) return false;
  }
  return p.length === t.length;
}

/** Shared default client. */
export const sim = new SimClient();
export const sq = sim;
