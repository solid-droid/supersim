import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProvider, SqClient } from "./index";

/** Minimal in-memory WebSocket double: records sends, lets the test drive open/message/close. */
class FakeWs {
  static all: FakeWs[] = [];
  readyState = 0;
  sent: any[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    FakeWs.all.push(this);
  }
  send(s: string) {
    this.sent.push(JSON.parse(s));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  deliver(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
}

const opts = { WebSocket: FakeWs as unknown as typeof WebSocket, instance: "tab1", trackFocus: false };
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  FakeWs.all = [];
  vi.useRealTimers();
});

describe("AppProvider", () => {
  it("registers on open with filled-in specs", () => {
    const p = new SqClient("http://hub").provide("demo", [{ id: "demo.a", title: "A", mutates: true }], () => 1, opts);
    const ws = FakeWs.all[0]!;
    expect(ws.url).toBe("ws://hub/api/apps/connect");
    ws.open();
    expect(p.online).toBe(true);
    expect(ws.sent[0]).toMatchObject({ type: "register", app: "demo", instance: "tab1" });
    expect(ws.sent[0].commands[0]).toEqual({ id: "demo.a", title: "A", description: "", args_schema: { type: "object" }, deterministic: false, mutates: true });
    ws.deliver({ type: "registered", commands: ["demo.a"], rejected: [] });
    expect(p.accepted).toEqual(["demo.a"]);
    p.close();
  });

  it("answers calls with results and errors", async () => {
    const p = new AppProvider("http://hub", "demo", [{ id: "demo.a", title: "A" }], async (cmd, args, caller) => {
      if (args.fail) throw new Error("make a copy");
      return { cmd, args, caller };
    }, opts);
    const ws = FakeWs.all[0]!;
    ws.open();
    ws.deliver({ type: "call", id: "c1", command: "demo.a", args: { x: 1 }, caller: "mcp" });
    ws.deliver({ type: "call", id: "c2", command: "demo.a", args: { fail: true }, caller: "mcp" });
    await flush();
    expect(ws.sent).toContainEqual({ type: "result", id: "c1", result: { cmd: "demo.a", args: { x: 1 }, caller: "mcp" } });
    expect(ws.sent).toContainEqual({ type: "error", id: "c2", message: "make a copy" });
    p.close();
  });

  it("reconnects with backoff and re-registers", async () => {
    vi.useFakeTimers();
    const p = new AppProvider("http://hub", "demo", [{ id: "demo.a", title: "A" }], () => null, opts);
    const seen: boolean[] = [];
    p.onStatus((o) => seen.push(o));
    FakeWs.all[0]!.open();
    FakeWs.all[0]!.close();
    expect(p.online).toBe(false);
    vi.advanceTimersByTime(600);
    expect(FakeWs.all.length).toBe(2);
    p.setSpecs([{ id: "demo.b", title: "B" }]);
    FakeWs.all[1]!.open();
    expect(FakeWs.all[1]!.sent[0].commands.map((c: { id: string }) => c.id)).toEqual(["demo.b"]);
    expect(seen).toEqual([false, true, false, true]);
    p.close();
    vi.advanceTimersByTime(60_000);
    expect(FakeWs.all.length).toBe(2);
  });

  it("sends focus and emit only while connected", () => {
    const p = new AppProvider("http://hub", "demo", [], () => null, opts);
    p.focus();
    const ws = FakeWs.all[0]!;
    expect(ws.sent).toEqual([]);
    ws.open();
    p.focus();
    p.emit("scene.changed", { n: 1 });
    expect(ws.sent.slice(1)).toEqual([{ type: "focus" }, { type: "emit", topic: "scene.changed", payload: { n: 1 } }]);
    p.close();
  });
});
