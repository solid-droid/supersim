import { bytesPerCall } from "@sq/sim-testkit";
import { describe, expect, it } from "vitest";
import { CORE_NODES, compile, type Graph, type NodeType } from "./graph.ts";

const types = new Map<string, NodeType>(CORE_NODES.map((type) => [type.type, type]));
const input: NodeType = { type: "input", label: "Input", inputs: [], outputs: ["out"], run: () => undefined };
types.set("input", input);

/** fear = clamp(falloff(distance) + hunger * -0.5) */
const fear: Graph = {
  nodes: [
    { id: "distance", type: "input" },
    { id: "hunger", type: "input" },
    { id: "near", type: "falloff", params: { near: 2, far: 8 } },
    { id: "half", type: "value", params: { value: -0.5 } },
    { id: "brave", type: "multiply" },
    { id: "sum", type: "add" },
    { id: "fear", type: "clamp" },
  ],
  links: [
    { from: "distance.out", to: "near.distance" },
    { from: "hunger.out", to: "brave.a" },
    { from: "half.out", to: "brave.b" },
    { from: "near.out", to: "sum.a" },
    { from: "brave.out", to: "sum.b" },
    { from: "sum.out", to: "fear.in" },
  ],
};

describe("graph runtime", () => {
  it("runs nodes in dependency order from inputs to outputs", () => {
    const compiled = compile(fear, types);
    if (!compiled.ok) throw new Error(compiled.error);
    const { values } = compiled.value;
    const set = (port: string, value: number) => {
      values[compiled.value.slot(port)] = value;
    };
    set("distance.out", 1);
    set("hunger.out", 0);
    compiled.value.run();
    expect(values[compiled.value.slot("fear.out")]).toBe(1);
    set("distance.out", 5);
    set("hunger.out", 0.6);
    compiled.value.run();
    expect(values[compiled.value.slot("fear.out")]).toBeCloseTo(0.5 - 0.3);
  });

  it("rejects loops, unknown nodes and bad wires", () => {
    expect(compile({ nodes: [{ id: "a", type: "nope" }], links: [] }, types).ok).toBe(false);
    const loop: Graph = {
      nodes: [
        { id: "a", type: "clamp" },
        { id: "b", type: "clamp" },
      ],
      links: [
        { from: "a.out", to: "b.in" },
        { from: "b.out", to: "a.in" },
      ],
    };
    const result = compile(loop, types);
    expect(!result.ok && result.error).toMatch(/loop/);
    expect(
      compile({ nodes: [{ id: "a", type: "clamp" }], links: [{ from: "a.nope", to: "a.in" }] }, types).ok,
    ).toBe(false);
  });

  it("allocates nothing per run", () => {
    const compiled = compile(fear, types);
    if (!compiled.ok) throw new Error(compiled.error);
    expect(bytesPerCall(() => compiled.value.run(), 20_000)).toBeLessThan(16);
  });
});
