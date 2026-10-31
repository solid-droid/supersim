import { definePlugin } from "@sq/sim-core";
import type { AgentService } from "@sq/sim-plugin-mcp";
import { s } from "@sq/sim-schema";
import { createTestKernel } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import type { ChatProvider, ToolCall } from "./index.ts";
import { parseJsonReply } from "./providers.ts";
import { runTurn } from "./turn.ts";

/** A pretend model that plays back scripted replies and records what it was sent. */
function scripted(replies: { text: string; calls?: Omit<ToolCall, "id">[] }[]) {
  const seen: { system: string; count: number }[] = [];
  const provider: ChatProvider = {
    id: "script",
    async reply(system, messages) {
      seen.push({ system, count: messages.length });
      const next = replies.shift() ?? { text: "done" };
      return { text: next.text, calls: (next.calls ?? []).map((call, i) => ({ id: `c${i}`, ...call })) };
    },
  };
  return { provider, seen };
}

async function setup() {
  const kernel = createTestKernel();
  kernel.plugins.register({
    manifest: { id: "trees", version: "1" },
    load: async () => definePlugin({ settings: s.struct({ density: s.float(1) }) }),
  });
  await kernel.plugins.start();
  // Just enough of the agent service: tools are commands, a turn is a batch.
  const agent: AgentService = {
    tools: () =>
      kernel.commands.list().map((def) => ({ name: def.id, description: "", schema: {}, mutates: true })),
    async call(tool, args) {
      if (!kernel.commands.list().some((def) => def.id === tool))
        return { ok: false, error: `unknown tool ${tool}` };
      const result = kernel.commands.issue(tool, args);
      return result.ok ? { ok: true, value: "done" } : result;
    },
    permission: () => "auto",
    startTurn: (label) => kernel.commands.startBatch(label),
    pending: () => [],
    answer: () => undefined,
    subscribe: () => () => undefined,
  };
  return { kernel, agent };
}

describe("assistant turn", () => {
  it("calls tools, feeds results back, and makes the whole turn one undo step", async () => {
    const { kernel, agent } = await setup();
    const { provider, seen } = scripted([
      { text: "Thinning.", calls: [{ tool: "config.set", args: { key: "trees.density", value: "0.5" } }] },
      { text: "", calls: [{ tool: "config.set", args: { key: "trees.density", value: "0.3" } }] },
      { text: "Done: density 0.3." },
    ]);
    const messages = await runTurn(
      { provider, agent, context: [() => "Nothing is selected."] },
      [],
      "thin the trees",
    );
    expect(messages.at(-1)).toMatchObject({ role: "assistant", text: "Done: density 0.3." });
    expect(messages.filter((m) => m.role === "tool").every((m) => m.role === "tool" && m.ok)).toBe(true);
    expect(seen[0]?.system).toContain("Nothing is selected.");
    expect(seen.map((step) => step.count)).toEqual([1, 3, 5]);
    expect(kernel.commands.history()).toHaveLength(1);
    kernel.commands.undo();
    expect(kernel.config.world.get("trees.density")).toBe(1);
  });

  it("reports failed tools to the model instead of stopping", async () => {
    const { agent } = await setup();
    const { provider } = scripted([
      { text: "", calls: [{ tool: "no.such", args: {} }] },
      { text: "That failed." },
    ]);
    const messages = await runTurn({ provider, agent, context: [] }, [], "do something odd");
    expect(messages.find((m) => m.role === "tool")).toMatchObject({ ok: false });
    expect(messages.at(-1)).toMatchObject({ text: "That failed." });
  });
});

describe("JSON protocol for text-only models", () => {
  const ids = () => "id";
  it("reads say and calls, even with chatter around the JSON", () => {
    expect(
      parseJsonReply(
        'Sure!\n{"say": "Placing it.", "calls": [{"tool": "gm.spawn", "args": {"entities": []}}]}',
        ids,
      ),
    ).toEqual({ text: "Placing it.", calls: [{ id: "id", tool: "gm.spawn", args: { entities: [] } }] });
  });
  it("takes non-JSON text as a plain reply", () => {
    expect(parseJsonReply("Hello there", ids)).toEqual({ text: "Hello there", calls: [] });
    expect(parseJsonReply("{ broken", ids)).toEqual({ text: "{ broken", calls: [] });
  });
});
