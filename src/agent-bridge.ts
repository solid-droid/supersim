import type { SqClient } from "@sim/client";
import type { AgentBridge } from "@sim/plugin-mcp";

/** The hub side of the "agent.bridge" service: tools registered as this app's commands, listed to MCP clients. */
export function createAgentBridge(client: SqClient): AgentBridge {
  return {
    publish(specs, handler) {
      const provider = client.provide(
        "supersim",
        specs.map((spec) => ({ ...spec })),
        (command, args, caller) => handler(command, args, caller),
      );
      return () => provider.close();
    },
  };
}
