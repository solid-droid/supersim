import { definePlugin, type Eid } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import type { UiRegistry } from "@sq/sim-ui";
import { Bot } from "lucide-react";
import { createAgent } from "./agent.ts";
import { type AgentBridge, type BridgeSpec, HUB_PREFIX, PERMISSIONS } from "./index.ts";
import { AgentsPanel } from "./panel.tsx";

const McpSettings = s.struct({
  /** Tool → auto / ask / never. Tools not listed: deleting asks, everything else is auto. */
  permissions: s.record(s.enumOf(PERMISSIONS, "auto")),
  /** Offer the tools to MCP clients through the hub (Claude Code, Claude Desktop, …). */
  shareWithHub: s.bool(true),
});

export const mcpModule = definePlugin({
  settings: McpSettings,
  setup(ctx) {
    const settings = ctx.liveSettings();
    const ui = ctx.use<UiRegistry>("ui");
    const agent = createAgent({
      world: ctx.world,
      commands: ctx.commands,
      components: ctx.components,
      config: ctx.config.world,
      settingsSchemas: ctx.settingsSchemas,
      permissions: () => settings.permissions,
      canAsk: ui !== undefined,
      selection: ctx.use<{ get(): readonly Eid[]; set(eids: readonly Eid[]): void }>("selection"),
    });
    ctx.provide("agent", agent);

    // Calls that need an answer open the Agents panel.
    const stopOpening = agent.subscribe(() => {
      if (agent.pending().length > 0) ui?.openOption("mcp.agents");
    });

    // Publish to the hub once every plugin is running (so every command is in the catalog).
    const bridge = ctx.use<AgentBridge>("agent.bridge");
    const published: { stop: (() => void) | undefined } = { stop: undefined };
    const publish = () => {
      published.stop?.();
      published.stop = undefined;
      if (!bridge || !settings.shareWithHub) return;
      const specs: BridgeSpec[] = agent.tools().map((tool) => ({
        id: HUB_PREFIX + tool.name,
        title: tool.name,
        description: tool.description,
        args_schema: tool.schema,
        deterministic: false,
        mutates: tool.mutates,
      }));
      published.stop = bridge.publish(specs, async (id, args, caller) => {
        const result = await agent.call(id.slice(HUB_PREFIX.length), args, caller || "mcp");
        if (!result.ok) throw new Error(result.error);
        return result.value;
      });
    };
    const removeStart = ctx.addSystem({
      name: "publish",
      phase: "input",
      run: () => {
        removeStart();
        publish();
      },
    });
    ctx.onSettingsChange(publish);

    const removeOption = ui?.addOption({
      id: "mcp.agents",
      workspace: "assistant",
      pinned: true,
      label: "Agents",
      icon: Bot,
      order: 40,
      body: () => <AgentsPanel agent={agent} online={bridge !== undefined && settings.shareWithHub} />,
    });

    return () => {
      removeOption?.();
      stopOpening();
      published.stop?.();
      for (const call of agent.pending()) agent.answer(call.id, false);
    };
  },
});
