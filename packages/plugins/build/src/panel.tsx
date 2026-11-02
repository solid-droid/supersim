import type { Commands, World } from "@sq/sim-core";
import { useEffect, useReducer } from "react";
import { type BuildService, Stroke } from "./index.ts";

/** The Build panel: the strokes in the world, how many wait to be rebuilt, and removing a stroke. */
export function BuildPanel({
  world,
  commands,
  service,
}: {
  readonly world: World;
  readonly commands: Commands;
  readonly service: BuildService;
}) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(refresh, 500);
    return () => clearInterval(timer);
  }, []);
  const strokes = world.query(Stroke).entities();
  const rows = Array.from(strokes, (eid) => {
    const stroke = world.get(eid, Stroke);
    return { uid: world.uidOf(eid), family: service.family(stroke.family)?.label ?? stroke.family, stroke };
  });
  const pending = service.pending();

  return (
    <>
      <div className="sim-panel__sub">
        {rows.length} stroke{rows.length === 1 ? "" : "s"}
        {pending > 0 ? ` · ${pending} rebuilding` : ""}
      </div>
      <div className="sim-panel__sub">
        Pick a building tool, then drag on the ground to draw. Drag a handle to reshape.
      </div>
      {rows.map(({ uid, family, stroke }) => (
        <div key={uid} className="sim-list__item">
          <select
            aria-label="variant"
            value={stroke.variant}
            onChange={(e) => commands.issue("build.setVariant", { uid, variant: e.target.value })}
          >
            {service.presets(stroke.family).map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
          <span>
            {family}{" "}
            <small>
              {stroke.variant} · {stroke.points.length} points
            </small>
          </span>
          <button type="button" onClick={() => commands.issue("build.removeStroke", { uids: [uid] })}>
            remove
          </button>
        </div>
      ))}
    </>
  );
}
