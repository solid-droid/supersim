import { err, ok, type Result } from "@sq/sim-core";

/**
 * Graphs (plan P5.1): nodes registered by plugins (math, sensors, actions), wired into a graph saved as JSON, and
 * compiled into one ordered list of small closures over a shared Float64Array of values. Running a compiled graph
 * allocates nothing: inputs are written into slots, nodes read and write slots, outputs are read back.
 */

/** A node type: named number inputs and outputs, a few number params, and how outputs follow from inputs. */
export interface NodeType {
  readonly type: string;
  readonly label: string;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  /** Params with their defaults (shown as knobs on the node). */
  readonly params?: Readonly<Record<string, number>>;
  /**
   * Computes outputs into `out` from `in` (both index into the values array). Called every run: no allocation.
   * `env` is whatever the caller passes (the entity, the world…).
   */
  run(
    values: Float64Array,
    inputs: Int32Array,
    outputs: Int32Array,
    params: Float64Array,
    env: unknown,
  ): void;
}

export interface GraphNode {
  readonly id: string;
  readonly type: string;
  readonly params?: Readonly<Record<string, number>>;
  /** Where it's drawn in the editor (ignored when running). */
  readonly x?: number;
  readonly y?: number;
}

/** A wire from one node's output to another node's input ("node.port"). */
export interface GraphLink {
  readonly from: string;
  readonly to: string;
}

export interface Graph {
  readonly nodes: readonly GraphNode[];
  readonly links: readonly GraphLink[];
}

export interface Compiled {
  /** Slot of a graph input or output ("node.port"), to write before and read after a run. */
  slot(port: string): number;
  readonly values: Float64Array;
  run(env?: unknown): void;
}

/** Compiles a graph: checks node types and wires, orders nodes so every input is ready, and lays out slots. */
export function compile(graph: Graph, types: ReadonlyMap<string, NodeType>): Result<Compiled, string> {
  const slots = new Map<string, number>();
  const slotOf = (port: string) => {
    let slot = slots.get(port);
    if (slot === undefined) {
      slot = slots.size;
      slots.set(port, slot);
    }
    return slot;
  };
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  for (const node of graph.nodes)
    if (!types.has(node.type)) return err(`unknown node type "${node.type}" (${node.id})`);

  // An input wired to an output shares its slot; unwired inputs get their own (written by the caller or 0).
  const source = new Map<string, string>();
  for (const link of graph.links) {
    const [fromNode, fromPort] = link.from.split(".");
    const [toNode, toPort] = link.to.split(".");
    const from = byId.get(fromNode ?? "");
    const to = byId.get(toNode ?? "");
    if (!from || !to) return err(`a wire joins a missing node: ${link.from} → ${link.to}`);
    if (!types.get(from.type)?.outputs.includes(fromPort ?? ""))
      return err(`${from.type} has no output "${fromPort}"`);
    if (!types.get(to.type)?.inputs.includes(toPort ?? "")) return err(`${to.type} has no input "${toPort}"`);
    if (source.has(link.to)) return err(`${link.to} has two wires into it`);
    source.set(link.to, link.from);
  }

  // Order: a node runs after every node feeding it (Kahn's algorithm); a cycle can't be ordered.
  const order: GraphNode[] = [];
  const waiting = new Map(graph.nodes.map((node) => [node.id, 0]));
  for (const link of graph.links) {
    const to = link.to.split(".")[0] ?? "";
    waiting.set(to, (waiting.get(to) ?? 0) + 1);
  }
  const ready = graph.nodes.filter((node) => waiting.get(node.id) === 0);
  while (ready.length > 0) {
    const node = ready.shift() as GraphNode;
    order.push(node);
    for (const link of graph.links) {
      if (link.from.split(".")[0] !== node.id) continue;
      const to = link.to.split(".")[0] ?? "";
      const left = (waiting.get(to) ?? 0) - 1;
      waiting.set(to, left);
      if (left === 0) ready.push(byId.get(to) as GraphNode);
    }
  }
  if (order.length !== graph.nodes.length) return err("the graph has a loop: some node waits on itself");

  const steps = order.map((node) => {
    const type = types.get(node.type) as NodeType;
    const inputs = Int32Array.from(type.inputs, (port) =>
      slotOf(source.get(`${node.id}.${port}`) ?? `${node.id}.${port}`),
    );
    const outputs = Int32Array.from(type.outputs, (port) => slotOf(`${node.id}.${port}`));
    const params = Float64Array.from(
      Object.entries(type.params ?? {}),
      ([key, value]) => node.params?.[key] ?? value,
    );
    return { type, inputs, outputs, params };
  });
  const values = new Float64Array(slots.size);
  return ok({
    values,
    slot(port) {
      return slots.get(source.get(port) ?? port) ?? -1;
    },
    run(env) {
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        if (step) step.type.run(values, step.inputs, step.outputs, step.params, env);
      }
    },
  });
}

/** Common nodes every graph can use: constants, arithmetic, comparisons, mixing, clamping. */
export const CORE_NODES: readonly NodeType[] = [
  {
    type: "value",
    label: "Value",
    inputs: [],
    outputs: ["out"],
    params: { value: 0 },
    run: (v, _i, o, p) => {
      v[o[0] ?? 0] = p[0] ?? 0;
    },
  },
  {
    type: "add",
    label: "Add",
    inputs: ["a", "b"],
    outputs: ["out"],
    run: (v, i, o) => {
      v[o[0] ?? 0] = (v[i[0] ?? 0] ?? 0) + (v[i[1] ?? 0] ?? 0);
    },
  },
  {
    type: "multiply",
    label: "Multiply",
    inputs: ["a", "b"],
    outputs: ["out"],
    run: (v, i, o) => {
      v[o[0] ?? 0] = (v[i[0] ?? 0] ?? 0) * (v[i[1] ?? 0] ?? 0);
    },
  },
  {
    type: "less",
    label: "Less than",
    inputs: ["a", "b"],
    outputs: ["out"],
    run: (v, i, o) => {
      v[o[0] ?? 0] = (v[i[0] ?? 0] ?? 0) < (v[i[1] ?? 0] ?? 0) ? 1 : 0;
    },
  },
  {
    type: "falloff",
    label: "Near → 1, far → 0",
    inputs: ["distance"],
    outputs: ["out"],
    params: { near: 3, far: 10 },
    run: (v, i, o, p) => {
      const d = v[i[0] ?? 0] ?? 0;
      const near = p[0] ?? 3;
      const far = p[1] ?? 10;
      v[o[0] ?? 0] = d <= near ? 1 : d >= far ? 0 : 1 - (d - near) / (far - near);
    },
  },
  {
    type: "clamp",
    label: "Clamp 0..1",
    inputs: ["in"],
    outputs: ["out"],
    run: (v, i, o) => {
      v[o[0] ?? 0] = Math.min(1, Math.max(0, v[i[0] ?? 0] ?? 0));
    },
  },
  {
    type: "max",
    label: "Bigger of",
    inputs: ["a", "b"],
    outputs: ["out"],
    run: (v, i, o) => {
      v[o[0] ?? 0] = Math.max(v[i[0] ?? 0] ?? 0, v[i[1] ?? 0] ?? 0);
    },
  },
];
