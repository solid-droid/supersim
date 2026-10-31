import { definePlugin, type PluginEntry, type ProjectService } from "@sq/sim-core";
import type { HubCall } from "@sq/sim-plugin-assistant";
import type { AgentBridge } from "@sq/sim-plugin-mcp";
import type { ViewHost } from "@sq/sim-plugin-render";
import { createUiRegistry, type UiRegistry } from "@sq/sim-ui";

export interface Host {
  readonly entry: PluginEntry;
  /** Tools and options plugins add to the floating UI (the "ui" service). */
  readonly ui: UiRegistry;
  /** Looks up a service from outside the engine (e.g. the UI asking the renderer which backend it uses). */
  use<T>(name: string): T | undefined;
}

/** The app's own plugin: gives the engine the canvas to draw on ("host.view") and lets the UI reach services. */
export function createHost(
  canvas: HTMLCanvasElement,
  project: ProjectService,
  hub: { bridge: AgentBridge; call: HubCall; workspace(): Promise<string> } | undefined,
): Host {
  const view: ViewHost = {
    canvas,
    pixelRatio: () => window.devicePixelRatio || 1,
    onResize(listener) {
      const observer = new ResizeObserver(() => listener());
      observer.observe(canvas);
      listener();
      return () => observer.disconnect();
    },
  };
  const ui = createUiRegistry();
  const lookup: { use: <T>(name: string) => T | undefined } = { use: () => undefined };
  const module = definePlugin({
    setup(ctx) {
      ctx.provide("host.view", view);
      ctx.provide("ui", ui);
      ctx.provide("project", project);
      if (hub) {
        ctx.provide("agent.bridge", hub.bridge);
        ctx.provide("hub.call", hub.call);
        // Opens a file (a path from the workspace root) in VS Code, through its vscode:// links.
        ctx.provide("editor.open", async (path: string) => {
          const root = (await hub.workspace()).replaceAll("\\", "/").replace(/\/$/, "");
          window.open(`vscode://file/${root}/${path}`);
        });
      }
      lookup.use = ctx.use;
      return () => {
        lookup.use = () => undefined;
      };
    },
  });
  return {
    entry: { manifest: { id: "host", version: "0.1.0", runs: "client" }, load: async () => module },
    ui,
    use: (name) => lookup.use(name),
  };
}
