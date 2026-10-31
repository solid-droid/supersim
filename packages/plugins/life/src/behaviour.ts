import type { Compiled, Graph, GraphService, NodeType } from "@sq/sim-plugin-graph";
import type { Agent } from "./agents.ts";

/** What a behaviour graph sees and decides, for one agent at a time (one object reused: no allocation). */
export interface Sense {
  agent: Agent | undefined;
  threatX: number;
  threatZ: number;
  /** No threat around (the player isn't playing): the sensor reads far away. */
  threatNear: boolean;
  /** Written by the graph's "flee" action. */
  flee: number;
}

const FAR = 1e6;

/** Node types animals' behaviours are made of (plan P5.6, behaviour graphs for bodies). */
export const BEHAVIOUR_NODES: readonly NodeType[] = [
  {
    type: "sense.threat",
    label: "Distance to player",
    inputs: [],
    outputs: ["distance"],
    run(values, _inputs, outputs, _params, env) {
      const sense = env as Sense;
      const agent = sense.agent;
      values[outputs[0] ?? 0] =
        agent && sense.threatNear ? Math.hypot(agent.x - sense.threatX, agent.z - sense.threatZ) : FAR;
    },
  },
  {
    type: "act.flee",
    label: "Flee (0..1)",
    inputs: ["weight"],
    outputs: [],
    run(values, inputs, _outputs, _params, env) {
      (env as Sense).flee = Math.max(0, Math.min(1, values[inputs[0] ?? 0] ?? 0));
    },
  },
];

/** The default behaviour: run when the player comes close (fully within 3 m, not at all beyond 9 m). */
export const SKITTISH: Graph = {
  nodes: [
    { id: "player", type: "sense.threat", x: 10, y: 20 },
    { id: "near", type: "falloff", params: { near: 3, far: 9 }, x: 160, y: 20 },
    { id: "flee", type: "act.flee", x: 310, y: 20 },
  ],
  links: [
    { from: "player.distance", to: "near.distance" },
    { from: "near.out", to: "flee.weight" },
  ],
};

/** A herd's compiled behaviour, recompiled when its graph changes (the Work Bench edits it). */
export function createBehaviour(graphs: GraphService | undefined) {
  const cache: { key: string; compiled: Compiled | undefined } = { key: "", compiled: undefined };
  const sense: Sense = { agent: undefined, threatX: 0, threatZ: 0, threatNear: false, flee: 0 };
  return {
    sense,
    use(graph: Graph | undefined): void {
      const key = graph ? JSON.stringify(graph) : "";
      if (key === cache.key) return;
      cache.key = key;
      const compiled = graph && graphs ? graphs.compile(graph) : undefined;
      cache.compiled = compiled?.ok ? compiled.value : undefined;
    },
    /** How much this agent wants to flee now. */
    fear(agent: Agent): number {
      if (!cache.compiled) return 0;
      sense.agent = agent;
      sense.flee = 0;
      cache.compiled.run(sense);
      return sense.flee;
    },
  };
}
