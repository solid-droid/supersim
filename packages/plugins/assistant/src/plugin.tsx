import { definePlugin, type Eid, Name, Transform } from "@sq/sim-core";
import type { AgentService } from "@sq/sim-plugin-mcp";
import { s } from "@sq/sim-schema";
import type { UiRegistry } from "@sq/sim-ui";
import { Sparkles } from "lucide-react";
import type { ChatProvider, HubCall } from "./index.ts";
import { type AssistantChat, ChatCard } from "./panel.tsx";
import { anthropicProvider, hubProvider, openAiCompatibleProvider } from "./providers.ts";
import type { ContextProvider } from "./turn.ts";

export const PROVIDERS = ["hub", "openai-compatible", "anthropic"] as const;

const AssistantSettings = s.struct({
  /** hub: the hub's local model (free, offline). openai-compatible: Ollama, llama.cpp… anthropic: Claude, own key. */
  provider: s.enumOf(PROVIDERS, "hub"),
  /** Model for the hub (empty: the hub's default). */
  hubModel: s.string(""),
  baseUrl: s.string("http://localhost:11434/v1"),
  openAiModel: s.string("llama3.2"),
  anthropicModel: s.string("claude-opus-5-5"),
});

/** API keys live in this device's storage only, never in project files. */
export const keyName = (provider: string) => `assistant.key.${provider}`;

const RECENT_HISTORY = 5;

export const assistantModule = definePlugin({
  settings: AssistantSettings,
  setup(ctx) {
    const agent = ctx.use<AgentService>("agent");
    const ui = ctx.use<UiRegistry>("ui");
    if (!agent || !ui) throw new Error('the assistant needs the "agent" and "ui" services');
    const settings = ctx.liveSettings();
    const hubCall = ctx.use<HubCall>("hub.call");
    const { storage } = ctx.platform;

    const provider = (): ChatProvider | string => {
      const key = storage.get(keyName(settings.provider)) || undefined;
      switch (settings.provider) {
        case "hub":
          return hubCall
            ? hubProvider(hubCall, settings.hubModel)
            : "No hub running: start it, or pick another model.";
        case "openai-compatible":
          return openAiCompatibleProvider(settings.baseUrl, settings.openAiModel, key);
        case "anthropic":
          return key ? anthropicProvider(key, settings.anthropicModel) : "Add your Anthropic API key below.";
      }
    };

    // What the assistant knows about the moment, besides what it reads through tools.
    const { world, commands } = ctx;
    const selection = ctx.use<{ get(): readonly Eid[] }>("selection");
    const describe = (eid: Eid) => {
      const name = world.has(eid, Name) ? ` "${world.get(eid, Name).name}"` : "";
      const at = world.has(eid, Transform)
        ? ` at ${world
            .get(eid, Transform)
            .position.map((v) => v.toFixed(1))
            .join(", ")}`
        : "";
      return `${world.uidOf(eid)}${name}${at}`;
    };
    const render = ctx.use<{
      camera: { position: { x: number; y: number; z: number } };
      origin: { x: number; z: number };
    }>("render");
    const context: ContextProvider[] = [
      () => {
        const eids = selection?.get().filter((eid) => world.exists(eid)) ?? [];
        return eids.length
          ? `Selected: ${eids.slice(0, 10).map(describe).join("; ")}`
          : "Nothing is selected.";
      },
      () => {
        if (!render) return undefined;
        const { position } = render.camera;
        const x = position.x + render.origin.x;
        const z = position.z + render.origin.z;
        return `Camera at ${x.toFixed(0)}, ${position.y.toFixed(0)}, ${z.toFixed(0)}.`;
      },
      () => {
        const recent = commands
          .history()
          .slice(-RECENT_HISTORY)
          .map((step) => step.command);
        return recent.length ? `Recent changes: ${recent.join(", ")}.` : undefined;
      },
      () => `World: ${world.count} entities.`,
    ];

    const chat: AssistantChat = {
      agent,
      provider,
      context,
      settings: () => settings,
      setProvider: (value) =>
        commands.issue("config.set", { key: "assistant.provider", value: JSON.stringify(value) }),
      key: () => storage.get(keyName(settings.provider)) ?? "",
      setKey: (value) =>
        value ? storage.set(keyName(settings.provider), value) : storage.remove(keyName(settings.provider)),
    };

    return ui.addOption({
      id: "assistant.chat",
      workspace: "assistant",
      label: "Assistant",
      icon: Sparkles,
      order: 1,
      body: () => <ChatCard chat={chat} />,
    });
  },
});
