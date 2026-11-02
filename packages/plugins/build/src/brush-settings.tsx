import type { Commands, Eid, World } from "@sq/sim-core";
import { SchemaForm, type SectionPanel } from "@sq/sim-ui";
import { type BuildService, Piece, Stroke } from "./index.ts";

/** What the brush section needs from the outside (the selection lives in the game master tools). */
export interface BrushSettingsDeps {
  readonly world: World;
  readonly commands: Commands;
  readonly service: BuildService;
  activeTool(): string | undefined;
  selected(): readonly Eid[];
}

/** Which of a brush's tunables each panel shows: colours, on/off switches, and the rest. */
const PANEL_OF = (kind: string): SectionPanel =>
  kind === "color" ? "colour" : kind === "bool" ? "utilities" : "tool";
const HEADINGS: Readonly<Record<SectionPanel, string>> = {
  tool: "settings",
  colour: "colours",
  utilities: "utilities",
};

/**
 * The brush part of a tool panel: the inspected stroke's tunables (changing them is undoable), or, with a brush
 * picked, what its next strokes start with. Null when neither applies.
 */
export function brushSettings(deps: BrushSettingsDeps, panel: SectionPanel) {
  const only = (_: string, field: { readonly kind: string }) => PANEL_OF(field.kind) === panel;
  const has = (fields: Readonly<Record<string, { readonly kind: string }>>) =>
    Object.values(fields).some((field) => PANEL_OF(field.kind) === panel);
  const { world, commands, service } = deps;
  const [first] = deps.selected().filter((eid) => world.exists(eid));
  if (first !== undefined && deps.selected().length === 1) {
    const uid = world.has(first, Piece) ? world.get(first, Piece).stroke : world.uidOf(first);
    const eid = uid === undefined ? undefined : world.eidOf(uid);
    if (eid === undefined || !world.has(eid, Stroke)) return null;
    const stroke = world.get(eid, Stroke);
    const family = service.family(stroke.family);
    if (!family?.tunables || !has(family.tunables.fields)) return null;
    const values = {
      ...service.presetValues(stroke.family, stroke.variant),
      ...((stroke.params ?? {}) as Record<string, unknown>),
    };
    return (
      <>
        <div className="sim-panel__sub">
          {family.label.toLowerCase()} {HEADINGS[panel]}
        </div>
        <SchemaForm
          schema={family.tunables}
          only={only}
          value={values}
          onChange={(key, value) =>
            commands.issue(
              "build.setParams",
              { uid, params: { [key]: value } },
              { group: `brush:${uid}.${key}` },
            )
          }
        />
      </>
    );
  }
  const tool = deps.activeTool();
  const picked = tool === undefined ? undefined : service.toolFamily(tool);
  const family = picked ? service.family(picked.family) : undefined;
  if (!picked || !family?.tunables || !has(family.tunables.fields)) return null;
  const values = {
    ...service.presetValues(picked.family, picked.preset),
    ...service.nextParams(picked.family),
  };
  return (
    <>
      <div className="sim-panel__sub">
        {family.label.toLowerCase()} {HEADINGS[panel]}: next strokes
      </div>
      <SchemaForm
        schema={family.tunables}
        only={only}
        value={values}
        onChange={(key, value) => service.setNextParams(picked.family, { [key]: value })}
      />
    </>
  );
}
