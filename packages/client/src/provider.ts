// App-provided commands: a browser app registers command specs with the hub over
// `/api/apps/connect`; the hub lists them in `/api/commands` + MCP `tools/list` and forwards calls
// back here. Reconnects (with backoff) and re-registers automatically; silent while the hub is offline.

import type { CommandSpec } from "./index";

/** Spec as an app declares it (defaults filled in on registration). */
export type ProvidedSpec = Pick<CommandSpec, "id" | "title"> & Partial<Omit<CommandSpec, "id" | "title">>;

export type ProvideHandler = (command: string, args: Record<string, unknown>, caller: string) => unknown | Promise<unknown>;

export interface ProviderOptions {
  /** Distinguishes tabs of the same app (defaults to a random id). */
  instance?: string;
  /** Per-call timeout the hub applies, ms (hub default 30 s). */
  timeoutMs?: number;
  /** Send `focus` when the window gains focus / becomes visible so calls route to this tab (browser only, default true). */
  trackFocus?: boolean;
  /** Injected for tests / non-browser runtimes. */
  WebSocket?: typeof WebSocket;
}

type Msg = { type: string; id?: string; command?: string; args?: Record<string, unknown>; caller?: string; commands?: string[]; rejected?: { id: string; reason: string }[] };

export class AppProvider {
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private statusListeners = new Set<(online: boolean) => void>();
  private detachFocus: (() => void) | null = null;
  public online = false;
  /** Ids the hub accepted / rejected on the last registration. */
  public accepted: string[] = [];
  public rejected: { id: string; reason: string }[] = [];
  readonly instance: string;

  constructor(
    public baseUrl: string,
    public readonly app: string,
    private specs: ProvidedSpec[],
    private handler: ProvideHandler,
    private opts: ProviderOptions = {},
  ) {
    this.instance = opts.instance ?? Math.random().toString(36).slice(2, 10);
    this.connect();
    if (opts.trackFocus !== false && typeof window !== "undefined" && typeof document !== "undefined") {
      const onFocus = () => this.focus();
      const onVis = () => document.visibilityState === "visible" && this.focus();
      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVis);
      this.detachFocus = () => {
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVis);
      };
    }
  }

  /** Replace the command set (re-registers if connected). */
  setSpecs(specs: ProvidedSpec[]) {
    this.specs = specs;
    this.register();
  }

  /** Route this app's commands to this tab. */
  focus() {
    this.send({ type: "focus" });
  }

  /** Publish an event on the hub bus as `<app>.<topic>`. */
  emit(topic: string, payload: unknown = null) {
    this.send({ type: "emit", topic, payload });
  }

  onStatus(fn: (online: boolean) => void): () => void {
    this.statusListeners.add(fn);
    fn(this.online);
    return () => this.statusListeners.delete(fn);
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.detachFocus?.();
    this.ws?.close();
    this.ws = null;
  }

  private setOnline(v: boolean) {
    if (this.online === v) return;
    this.online = v;
    this.statusListeners.forEach((f) => f(v));
  }

  private send(m: unknown) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  private register() {
    const commands = this.specs.map((s) => ({ description: "", args_schema: { type: "object" }, deterministic: false, mutates: false, ...s }));
    this.send({ type: "register", app: this.app, instance: this.instance, commands, ...(this.opts.timeoutMs ? { timeout_ms: this.opts.timeoutMs } : {}) });
  }

  private connect() {
    const WS = this.opts.WebSocket ?? (typeof WebSocket === "undefined" ? undefined : WebSocket);
    if (this.closed || this.ws || !WS) return;
    let ws: WebSocket;
    try {
      ws = new WS(this.baseUrl.replace(/^http/, "ws") + "/api/apps/connect");
    } catch {
      return this.schedule();
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setOnline(true);
      this.register();
    };
    ws.onmessage = (m) => {
      let msg: Msg;
      try {
        msg = JSON.parse(typeof m.data === "string" ? m.data : "");
      } catch {
        return;
      }
      if (msg.type === "registered") {
        this.accepted = msg.commands ?? [];
        this.rejected = msg.rejected ?? [];
      } else if (msg.type === "call" && msg.id && msg.command) void this.dispatch(msg.id, msg.command, msg.args ?? {}, msg.caller ?? "hub");
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.setOnline(false);
      this.schedule();
    };
    ws.onerror = () => ws.close();
  }

  private schedule() {
    if (this.closed || this.timer) return;
    const delay = Math.min(15_000, 500 * 2 ** this.retry++);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect();
    }, delay);
  }

  private async dispatch(id: string, command: string, args: Record<string, unknown>, caller: string) {
    try {
      const result = await this.handler(command, args, caller);
      this.send({ type: "result", id, result: result === undefined ? null : result });
    } catch (e) {
      this.send({ type: "error", id, message: e instanceof Error ? e.message : String(e) });
    }
  }
}
