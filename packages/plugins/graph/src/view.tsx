import { useRef, useState } from "react";
import type { Graph, GraphNode, NodeType } from "./graph.ts";

const NODE_W = 120;
const ROW = 16;
const HEAD = 20;

/** Port positions on a node box (inputs on the left, outputs on the right). */
function portAt(
  node: GraphNode,
  type: NodeType | undefined,
  port: string,
  side: "in" | "out",
): [number, number] {
  const list = side === "in" ? (type?.inputs ?? []) : (type?.outputs ?? []);
  const index = Math.max(0, list.indexOf(port));
  return [(node.x ?? 0) + (side === "in" ? 0 : NODE_W), (node.y ?? 0) + HEAD + ROW * index + ROW / 2];
}

/**
 * A small graph editor (plan P5.1): drag nodes, click an output then an input to wire them (click a wire to cut
 * it), edit numbers on nodes. Every change is handed back as a new graph; nothing is kept here but the drag.
 */
export function GraphView({
  graph,
  types,
  readOnly,
  onChange,
}: {
  readonly graph: Graph;
  readonly types: ReadonlyMap<string, NodeType>;
  readonly readOnly?: boolean;
  onChange(next: Graph): void;
}) {
  const [wiring, setWiring] = useState<string>();
  const drag = useRef<{ id: string; dx: number; dy: number } | undefined>(undefined);
  const svg = useRef<SVGSVGElement>(null);
  const width = Math.max(320, ...graph.nodes.map((node) => (node.x ?? 0) + NODE_W + 20));
  const height = Math.max(
    200,
    ...graph.nodes.map((node) => {
      const type = types.get(node.type);
      return (
        (node.y ?? 0) + HEAD + ROW * Math.max(type?.inputs.length ?? 0, type?.outputs.length ?? 0, 1) + 40
      );
    }),
  );
  const local = (event: { clientX: number; clientY: number }) => {
    const box = svg.current?.getBoundingClientRect();
    return [event.clientX - (box?.left ?? 0), event.clientY - (box?.top ?? 0)] as const;
  };
  const move = (id: string, x: number, y: number) =>
    onChange({ ...graph, nodes: graph.nodes.map((node) => (node.id === id ? { ...node, x, y } : node)) });

  return (
    <svg
      ref={svg}
      className="graph"
      width={width}
      height={height}
      role="img"
      aria-label="graph"
      onPointerMove={(event) => {
        const held = drag.current;
        if (!held || readOnly) return;
        const [x, y] = local(event);
        move(held.id, Math.max(0, x - held.dx), Math.max(0, y - held.dy));
      }}
      onPointerUp={() => {
        drag.current = undefined;
      }}
    >
      {graph.links.map((link) => {
        const [fromId, fromPort] = link.from.split(".");
        const [toId, toPort] = link.to.split(".");
        const from = graph.nodes.find((node) => node.id === fromId);
        const to = graph.nodes.find((node) => node.id === toId);
        if (!from || !to) return null;
        const [ax, ay] = portAt(from, types.get(from.type), fromPort ?? "", "out");
        const [bx, by] = portAt(to, types.get(to.type), toPort ?? "", "in");
        const bend = Math.max(30, (bx - ax) / 2);
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: a wire is cut by clicking it (keyboard: the node list)
          <path
            key={`${link.from}>${link.to}`}
            className="graph__wire"
            d={`M${ax},${ay} C${ax + bend},${ay} ${bx - bend},${by} ${bx},${by}`}
            onClick={() => !readOnly && onChange({ ...graph, links: graph.links.filter((l) => l !== link) })}
          />
        );
      })}
      {graph.nodes.map((node) => {
        const type = types.get(node.type);
        const rows = Math.max(type?.inputs.length ?? 0, type?.outputs.length ?? 0, 1);
        const x = node.x ?? 0;
        const y = node.y ?? 0;
        return (
          <g key={node.id}>
            <rect
              className="graph__node"
              x={x}
              y={y}
              width={NODE_W}
              height={HEAD + rows * ROW + 6}
              rx={8}
              onPointerDown={(event) => {
                const [px, py] = local(event);
                drag.current = { id: node.id, dx: px - x, dy: py - y };
              }}
            />
            <text className="graph__title" x={x + 8} y={y + 14}>
              {type?.label ?? node.type}
            </text>
            {type?.inputs.map((port) => {
              const [px, py] = portAt(node, type, port, "in");
              return (
                <g key={`in:${port}`}>
                  {/* biome-ignore lint/a11y/noStaticElementInteractions: ports are wired with the pointer */}
                  <circle
                    className="graph__port"
                    cx={px}
                    cy={py}
                    r={5}
                    onClick={() => {
                      if (readOnly || !wiring) return;
                      const to = `${node.id}.${port}`;
                      onChange({
                        ...graph,
                        links: [...graph.links.filter((l) => l.to !== to), { from: wiring, to }],
                      });
                      setWiring(undefined);
                    }}
                  />
                  <text className="graph__port-name" x={px + 8} y={py + 4}>
                    {port}
                  </text>
                </g>
              );
            })}
            {type?.outputs.map((port) => {
              const [px, py] = portAt(node, type, port, "out");
              const id = `${node.id}.${port}`;
              return (
                <g key={`out:${port}`}>
                  {/* biome-ignore lint/a11y/noStaticElementInteractions: ports are wired with the pointer */}
                  <circle
                    className={`graph__port${wiring === id ? " graph__port--active" : ""}`}
                    cx={px}
                    cy={py}
                    r={5}
                    onClick={() => !readOnly && setWiring(wiring === id ? undefined : id)}
                  />
                  <text className="graph__port-name" x={px - 8} y={py + 4} textAnchor="end">
                    {port}
                  </text>
                </g>
              );
            })}
            {Object.entries(type?.params ?? {}).map(([key, fallback], i) => (
              <foreignObject
                key={key}
                x={x + 4}
                y={y + HEAD + rows * ROW + 8 + i * 22}
                width={NODE_W - 8}
                height={20}
              >
                <input
                  className="graph__param"
                  type="number"
                  aria-label={`${node.id} ${key}`}
                  disabled={readOnly}
                  value={node.params?.[key] ?? fallback}
                  step={0.1}
                  onChange={(event) =>
                    onChange({
                      ...graph,
                      nodes: graph.nodes.map((n) =>
                        n.id === node.id
                          ? { ...n, params: { ...n.params, [key]: Number(event.target.value) } }
                          : n,
                      ),
                    })
                  }
                />
              </foreignObject>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
