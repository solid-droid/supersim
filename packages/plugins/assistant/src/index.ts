import type { PluginEntry } from "@sq/sim-core";

/** One message of a conversation with a model. Tool results come back as `tool` messages. */
export type ChatMessage =
  | {
      readonly role: "user" | "assistant";
      readonly text: string;
      readonly calls?: readonly ToolCall[];
      /** The provider's own reply (sent back unchanged on the next request). */
      readonly raw?: unknown;
    }
  | {
      readonly role: "tool";
      readonly id: string;
      readonly tool: string;
      readonly ok: boolean;
      readonly text: string;
    };

export interface ToolCall {
  readonly id: string;
  readonly tool: string;
  readonly args: unknown;
}

export interface ToolInfo {
  readonly name: string;
  readonly description: string;
  readonly schema: unknown;
}

/** A model the assistant talks to: text in, text and tool calls out. */
export interface ChatProvider {
  readonly id: string;
  reply(
    system: string,
    messages: readonly ChatMessage[],
    tools: readonly ToolInfo[],
  ): Promise<{ readonly text: string; readonly calls: readonly ToolCall[]; readonly raw?: unknown }>;
}

/** The "hub.call" service the app provides when a hub runs: calls any hub command (e.g. `ai.chat`). */
export type HubCall = (command: string, args: Record<string, unknown>) => Promise<unknown>;

/** A chat card that builds with the agent tools: "put a fence around the well" (plan §3.7). */
export const assistantPlugin: PluginEntry = {
  manifest: { id: "assistant", version: "0.1.0", runs: "client", gmOnly: true, needs: ["mcp"] },
  load: async () => (await import("./plugin.tsx")).assistantModule,
};
