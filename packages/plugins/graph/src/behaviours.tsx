import type { BuildService } from "@sq/sim-plugin-build";
import { useEffect, useReducer, useState } from "react";
import type { Graph, NodeType } from "./graph.ts";
import { GraphView } from "./view.tsx";

/** Kept while the panel is closed. */
const kept = { family: "", preset: "" };

/**
 * Behaviours (plan P5.6): the behaviour graph of any family that has one (animals now), per preset. Built-in
 * presets are read-only: make a copy to change how a herd behaves; placed animals follow it right away.
 */
export function Behaviours({
  build,
  types,
  compile,
}: {
  readonly build: BuildService;
  readonly types: () => ReadonlyMap<string, NodeType>;
  compile(graph: Graph): { ok: boolean; error?: string };
}) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, []);
  const families = build
    .families()
    .filter((family) => family.tunables?.fields && "behaviour" in family.tunables.fields);
  const family = families.find((f) => f.id === kept.family) ?? families[0];
  if (!family) return <div className="files__note">Nothing has a behaviour yet (draw some animals).</div>;
  const presets = build.presets(family.id);
  const preset = presets.find((p) => p.id === kept.preset) ?? presets[0];
  if (!preset) return null;
  const graph = build.presetValues(family.id, preset.id).behaviour as Graph | undefined;

  return (
    <>
      <div className="sim-history__actions">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === preset.id}
            onClick={() => {
              kept.family = family.id;
              kept.preset = p.id;
              refresh();
            }}
          >
            {p.label}
            {p.builtIn ? " 🔒" : ""}
          </button>
        ))}
      </div>
      {preset.builtIn && (
        <div className="sim-history__actions">
          <span className="files__note">Built-in: read-only.</span>
          <button
            type="button"
            onClick={() => {
              const copy = build.copyPreset(family.id, preset.id, `${preset.label} (mine)`);
              if (copy.ok) {
                kept.family = family.id;
                kept.preset = copy.value;
              }
              refresh();
            }}
          >
            make a copy
          </button>
        </div>
      )}
      {graph && (
        <div className="graph__frame">
          <GraphView
            graph={graph}
            types={types()}
            readOnly={preset.builtIn === true}
            onChange={(next) => {
              const compiled = compile(next);
              setProblem(compiled.ok ? undefined : compiled.error);
              build.setPresetValue(family.id, preset.id, "behaviour", next);
              refresh();
            }}
          />
        </div>
      )}
      {problem && <div className="files__card files__card--problem">{problem}</div>}
      <div className="files__note">Click an output, then an input, to wire them; click a wire to cut it.</div>
    </>
  );
}
