import { definePlugin } from "@sq/sim-core";
import { CORE_NODES, compile, type NodeType } from "./graph.ts";
import type { GraphService } from "./index.ts";

export const graphModule = definePlugin({
  setup(ctx) {
    const types = new Map<string, NodeType>(CORE_NODES.map((type) => [type.type, type]));
    const service: GraphService = {
      addNode(type) {
        types.set(type.type, type);
        return () => {
          if (types.get(type.type) === type) types.delete(type.type);
        };
      },
      types: () => types,
      compile: (graph) => compile(graph, types),
    };
    ctx.provide("graph", service);
    // The Behaviours panel needs a screen and the build tools (game master); it's loaded only there.
    if (ctx.build !== "gm") return;
    const cleanup: { stop: (() => void) | undefined } = { stop: undefined };
    void import("./panel.tsx").then(({ addBehavioursPanel }) => {
      cleanup.stop = addBehavioursPanel(ctx, service);
    });
    return () => cleanup.stop?.();
  },
});
