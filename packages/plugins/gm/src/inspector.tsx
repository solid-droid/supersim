import { type Commands, type ComponentRegistry, type Eid, Name, Transform, type World } from "@sq/sim-core";
import { Shape } from "@sq/sim-plugin-render";
import { SchemaForm } from "@sq/sim-ui";
import { useEffect, useReducer, useState } from "react";
import type { GizmoMode } from "./gizmo.ts";
import type { SelectionService } from "./index.ts";

/** What a generated piece belongs to: its stroke, family and variant, and the variants it could switch to. */
export interface PartOf {
  readonly stroke: string;
  readonly family: string;
  readonly variant: string;
  readonly variants: readonly { readonly id: string; readonly label: string }[];
}

export interface InspectorProps {
  readonly world: World;
  readonly commands: Commands;
  readonly components: ComponentRegistry;
  readonly selection: SelectionService;
  readonly gizmo: { mode(): GizmoMode; setMode(mode: GizmoMode): void };
  /** The stroke a generated piece belongs to (wall stones, fence posts…), if it is one. */
  partOf(eid: Eid): PartOf | undefined;
  duplicate(): void;
  remove(): void;
}

/** Re-renders on selection changes and a few times a second (values change under gizmo drags and undo). */
function useLive(selection: SelectionService): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => selection.subscribe(bump), [selection]);
  useEffect(() => {
    const timer = setInterval(bump, 150);
    return () => clearInterval(timer);
  }, []);
}

const MODES: readonly { readonly mode: GizmoMode; readonly label: string }[] = [
  { mode: "translate", label: "move" },
  { mode: "rotate", label: "rotate" },
  { mode: "scale", label: "scale" },
];

/** Components with forms of their own here, or that aren't for hand editing. */
const OWN_FORMS = new Set(["Name", "Shape", "Transform", "Stroke", "Mind"]);

/**
 * The selected entity's components as generated forms; every edit is an undoable command. A generated piece shows
 * the stroke it belongs to instead (editing a stone would be undone by the next rebuild).
 */
export function Inspector(props: InspectorProps) {
  const { world, commands, components, selection, gizmo, duplicate, remove } = props;
  useLive(selection);
  const [mode, setModeState] = useState(gizmo.mode());
  const setMode = (next: GizmoMode) => {
    setModeState(next);
    gizmo.setMode(next);
  };
  const selected = selection.get().filter((eid) => world.exists(eid));
  if (selected.length === 0) {
    return (
      <div className="sim-panel__sub">
        Tap something in the world to select it. Shift-tap adds to the selection.
      </div>
    );
  }
  const eid = selected[0] as Eid;
  const part = selected.length === 1 ? props.partOf(eid) : undefined;
  const editable =
    selected.length === 1 && !part && !components.all().some((def) => def.transient && world.has(eid, def));
  const actions = (
    <div className="sim-history__actions">
      {editable &&
        MODES.map((entry) => (
          <button
            key={entry.mode}
            type="button"
            aria-pressed={entry.mode === mode}
            onClick={() => setMode(entry.mode)}
          >
            {entry.label}
          </button>
        ))}
      {(editable || selected.length > 1) && (
        <button type="button" onClick={duplicate}>
          duplicate
        </button>
      )}
      <button type="button" onClick={remove}>
        {part ? "remove the whole stroke" : "delete"}
      </button>
    </div>
  );
  if (selected.length > 1) {
    return (
      <>
        {actions}
        <div className="sim-panel__sub">{selected.length} selected</div>
      </>
    );
  }
  if (part) {
    return (
      <>
        {actions}
        <div className="sim-panel__sub">part of a {part.family}</div>
        <div className="files__note">
          Generated from its stroke: drag the stroke's handles (with its tool picked) or switch its variant.
        </div>
        <select
          aria-label="variant"
          value={part.variant}
          onChange={(e) => commands.issue("build.setVariant", { uid: part.stroke, variant: e.target.value })}
        >
          {part.variants.map((variant) => (
            <option key={variant.id} value={variant.id}>
              {variant.label}
            </option>
          ))}
        </select>
      </>
    );
  }
  if (!editable) {
    return (
      <>
        {actions}
        <div className="files__note">
          This is made by the world as it runs (an animal, you): nothing to edit here.
        </div>
      </>
    );
  }

  const uid = world.uidOf(eid);
  const others = components
    .all()
    .filter((def) => !def.transient && !OWN_FORMS.has(def.name) && world.has(eid, def));
  return (
    <>
      {actions}
      {world.has(eid, Name) && (
        <SchemaForm
          schema={Name.schema}
          value={world.get(eid, Name)}
          onChange={(_, value) =>
            commands.issue("gm.rename", { uid, name: String(value) }, { group: `inspect:${uid}.name` })
          }
        />
      )}
      {world.has(eid, Shape) && (
        <>
          <div className="sim-panel__sub">shape</div>
          <SchemaForm
            schema={Shape.schema}
            value={world.get(eid, Shape)}
            onChange={(key, value) =>
              commands.issue(
                "gm.setShape",
                { uid, ...world.get(eid, Shape), [key]: value },
                { group: `inspect:${uid}.${key}` },
              )
            }
          />
        </>
      )}
      {world.has(eid, Transform) && (
        <>
          <div className="sim-panel__sub">transform</div>
          <SchemaForm
            schema={Transform.schema}
            value={world.get(eid, Transform)}
            onChange={(key, value) =>
              commands.issue(
                "gm.transform",
                { uid, ...world.get(eid, Transform), [key]: value },
                { group: `inspect:${uid}.${key}` },
              )
            }
          />
        </>
      )}
      {others.map((def) => (
        <div key={def.name}>
          <div className="sim-panel__sub">{def.name.toLowerCase()}</div>
          <SchemaForm
            schema={def.schema}
            value={world.get(eid, def)}
            onChange={(key, value) =>
              commands.issue(
                "gm.setComponent",
                { uid, component: def.name, values: { [key]: value } },
                { group: `inspect:${uid}.${def.name}.${key}` },
              )
            }
          />
        </div>
      ))}
    </>
  );
}
