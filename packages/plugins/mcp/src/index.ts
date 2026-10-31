import type { PluginEntry, Result } from "@sq/sim-core";
import type { JsonSchema } from "@sq/sim-schema";

/** Whether an agent may use a tool by itself, must ask the person first, or may never use it. */
export const PERMISSIONS = ["auto", "ask", "never"] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Something an agent can do or read: every command, plus tools to look at the world, settings and history. */
export interface AgentTool {
  readonly name: string;
  readonly description: string;
  readonly schema: JsonSchema;
  /** Changes the world (and so goes through permissions and undo). */
  readonly mutates: boolean;
}

/** A call waiting for the person to allow or refuse it. */
export interface PendingCall {
  readonly id: number;
  readonly tool: string;
  readonly args: unknown;
  /** Who asked: "mcp" for agents through the hub, "assistant" for the built-in one. */
  readonly caller: string;
}

/** The "agent" service: the one door every AI agent goes through (plan §3.7). */
export interface AgentService {
  tools(): readonly AgentTool[];
  /** Runs a tool after checking its permission (asking the person if needed). */
  call(tool: string, args: unknown, caller: string): Promise<Result<unknown, string>>;
  permission(tool: string): Permission;
  /** Starts a turn: everything agents change until the returned function is called is one undo step. */
  startTurn(label: string): () => void;
  pending(): readonly PendingCall[];
  answer(id: number, allow: boolean): void;
  /** Called when pending calls or permissions change; returns a stop function. */
  subscribe(listener: () => void): () => void;
}

/** Shape of a tool as the hub lists it for MCP clients. */
export interface BridgeSpec {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly args_schema: JsonSchema;
  readonly deterministic: boolean;
  readonly mutates: boolean;
}

/**
 * The "agent.bridge" service the app provides when a hub is running: publishes tools to MCP clients (Claude
 * Code, Claude Desktop, …) and forwards their calls here.
 */
export interface AgentBridge {
  publish(
    specs: readonly BridgeSpec[],
    handler: (tool: string, args: Record<string, unknown>, caller: string) => Promise<unknown>,
  ): () => void;
}

/** Prefix of every SuperSim tool on the hub (tool `gm.spawn` is `supersim.gm.spawn` there). */
export const HUB_PREFIX = "supersim.";

/** AI agents: the tool catalog, permissions with approvals, and MCP through the hub (plan §3.7, P1.9). */
export const mcpPlugin: PluginEntry = {
  manifest: { id: "mcp", version: "0.1.0", runs: "client", gmOnly: true },
  load: async () => (await import("./plugin.tsx")).mcpModule,
};
