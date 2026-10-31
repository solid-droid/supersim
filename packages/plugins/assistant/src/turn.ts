import type { AgentService } from "@sq/sim-plugin-mcp";
import type { ChatMessage, ChatProvider, ToolInfo } from "./index.ts";

/** Most model round trips in one turn (each may call several tools). */
export const MAX_STEPS = 8;
/** Tool results longer than this are cut, so one big read doesn't fill the model's context. */
const MAX_RESULT_CHARS = 4000;

const SYSTEM = `You are the builder's assistant inside SuperSim, a calm open-world builder.
You change the world only through the tools. Coordinates are metres: x east, z south, y up; the ground is y = 0.
Look before you act (world.describe, world.entity, selection.get) when you need positions or uids.
Give new things readable names and fresh uids (e.g. "fence-1"). Keep replies short: say what you did.
If a tool fails or is refused, say so plainly and don't retry the same call.`;

/** What the assistant knows about the moment (selection, camera, recent changes…), one line per provider. */
export type ContextProvider = () => string | undefined;

export interface TurnOptions {
  readonly provider: ChatProvider;
  readonly agent: AgentService;
  readonly context: readonly ContextProvider[];
  /** Called after each step, so the chat shows tool calls as they happen. */
  onUpdate?(messages: readonly ChatMessage[]): void;
}

const cut = (text: string) =>
  text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}… (cut)` : text;

/**
 * One assistant turn: the model answers, calls tools through the agent service (permissions and approvals apply),
 * sees the results, and goes on until it stops calling tools. Everything it changes is one undo step.
 */
export async function runTurn(
  options: TurnOptions,
  history: readonly ChatMessage[],
  request: string,
): Promise<ChatMessage[]> {
  const { provider, agent } = options;
  const tools: ToolInfo[] = agent
    .tools()
    .map(({ name, description, schema }) => ({ name, description, schema }));
  const facts = options.context.map((provide) => provide()).filter(Boolean);
  const system = facts.length ? `${SYSTEM}\n\nRight now:\n${facts.join("\n")}` : SYSTEM;
  const messages: ChatMessage[] = [...history, { role: "user", text: request }];
  const endTurn = agent.startTurn(`assistant: ${request.slice(0, 60)}`);
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const reply = await provider.reply(system, messages, tools);
      messages.push({ role: "assistant", text: reply.text, calls: reply.calls, raw: reply.raw });
      options.onUpdate?.(messages);
      if (reply.calls.length === 0) return messages;
      for (const call of reply.calls) {
        const result = await agent.call(call.tool, call.args, "assistant");
        messages.push({
          role: "tool",
          id: call.id,
          tool: call.tool,
          ok: result.ok,
          text: cut(result.ok ? JSON.stringify(result.value ?? null) : result.error),
        });
      }
      options.onUpdate?.(messages);
    }
    messages.push({ role: "assistant", text: `(stopped after ${MAX_STEPS} steps)` });
    return messages;
  } finally {
    endTurn();
  }
}
