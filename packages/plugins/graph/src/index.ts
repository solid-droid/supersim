import type { PluginEntry, Result } from "@sq/sim-core";
import type { Compiled, Graph, NodeType } from "./graph.ts";

export type { Compiled, Graph, GraphLink, GraphNode, NodeType } from "./graph.ts";
export { CORE_NODES, compile } from "./graph.ts";
export { GraphView } from "./view.tsx";

/** The "graph" service: plugins add node types; anyone compiles graphs made of them. */
export interface GraphService {
  addNode(type: NodeType): () => void;
  types(): ReadonlyMap<string, NodeType>;
  compile(graph: Graph): Result<Compiled, string>;
}

/** Graphs (P5.1): node registry, compiler and editor view. */
export const graphPlugin: PluginEntry = {
  manifest: { id: "graph", version: "0.1.0", runs: "both" },
  load: async () => (await import("./plugin.ts")).graphModule,
};
