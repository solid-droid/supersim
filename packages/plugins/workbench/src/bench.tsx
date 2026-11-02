import type { BuildService } from "@sq/sim-plugin-build";
import { SchemaForm } from "@sq/sim-ui";
import { useEffect, useReducer, useState } from "react";
import type { Stage } from "./stage.ts";

/** The Work Bench column splits a brush's tunables like the World Builder does. */
export type BenchPart = "settings" | "colour" | "utilities";
const PART_OF = (kind: string): BenchPart =>
  kind === "color" ? "colour" : kind === "bool" ? "utilities" : "settings";

/** Re-renders as the stage changes (another brush picked from the top row, a preset copied…). */
function useStage(stage: Stage): void {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => stage.subscribe(refresh), [stage]);
}

/**
 * One part of the brush on the bench (plan §3.6, Component Builder): its presets and settings, its colours, or its
 * on/off utilities. Built-in presets are read-only: make a copy to tune it (copies show up in the toolbox right
 * away). The stage follows every change.
 */
export function Bench({
  build,
  stage,
  part,
}: {
  readonly build: BuildService;
  readonly stage: Stage;
  readonly part: BenchPart;
}) {
  useStage(stage);
  const [copyName, setCopyName] = useState("");
  const [problem, setProblem] = useState<string>();
  const family = build.family(stage.family);
  const presets = family ? build.presets(family.id) : [];
  const preset = presets.find((p) => p.id === stage.preset) ?? presets[0];
  if (!family || !preset)
    return <div className="files__note">Pick a brush in the top row to put it on the stage.</div>;
  const fields = family.tunables?.fields ?? {};
  const mine = Object.values(fields).some((field) => PART_OF(field.kind) === part);

  return (
    <>
      <div className="sim-panel__sub">{family.label.toLowerCase()}</div>
      {part === "settings" && (
        <>
          <div className="sim-history__actions">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === preset.id}
                onClick={() => stage.show(family.id, p.id)}
              >
                {p.label}
                {p.builtIn ? " 🔒" : ""}
              </button>
            ))}
          </div>
          <div className="files__row">
            <input
              type="text"
              aria-label="copy name"
              placeholder={`${preset.label} copy`}
              value={copyName}
              onChange={(e) => setCopyName(e.target.value)}
            />
            <button
              type="button"
              onClick={() => {
                const copied = build.copyPreset(family.id, preset.id, copyName || `${preset.label} copy`);
                if (!copied.ok) setProblem(copied.error);
                else {
                  setCopyName("");
                  setProblem(undefined);
                  stage.show(family.id, copied.value);
                }
              }}
            >
              make a copy
            </button>
          </div>
        </>
      )}
      {preset.builtIn && mine && (
        <div className="files__note">
          {preset.label} is built in, so it's read-only. Make a copy to tune it.
        </div>
      )}
      {problem && <div className="files__card files__card--problem">{problem}</div>}
      {family.tunables && mine ? (
        <SchemaForm
          schema={family.tunables}
          only={(_, field) => PART_OF(field.kind) === part}
          value={build.presetValues(family.id, preset.id)}
          readOnly={preset.builtIn === true}
          onChange={(key, value) => {
            const changed = build.setPresetValue(family.id, preset.id, key, value);
            setProblem(changed.ok ? undefined : changed.error);
          }}
        />
      ) : (
        <div className="files__note">
          {family.label} has no {part === "settings" ? "settings" : part} to change.
        </div>
      )}
      {part === "settings" && !preset.builtIn && (
        <div className="sim-history__actions">
          <button
            type="button"
            onClick={() => {
              build.removePreset(preset.id);
              stage.show(family.id, presets[0]?.id ?? "");
            }}
          >
            delete preset
          </button>
        </div>
      )}
    </>
  );
}

/** Trying the brush out: other random seeds, a fresh stage, and what it costs to build and draw. */
export function TestBench({ stage }: { readonly stage: Stage }) {
  useStage(stage);
  if (!stage.active) return <div className="files__note">Pick a brush in the top row to test it.</div>;
  const cost = stage.cost();
  return (
    <>
      <div className="sim-history__actions">
        <button type="button" onClick={() => stage.reseed()}>
          new random seeds
        </button>
        <button type="button" onClick={() => stage.refresh()}>
          build again
        </button>
      </div>
      <div className="sim-panel__sub">cost</div>
      <div className="files__note">
        {cost.strokes} strokes · {cost.pieces} pieces · {cost.triangles.toLocaleString()} triangles · generate{" "}
        {cost.generateMs.toFixed(2)} ms
      </div>
    </>
  );
}
