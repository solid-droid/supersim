import type { Commands, Eid, World } from "@sim/core";
import { SchemaForm, type SectionPanel } from "@sim/ui";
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
/** Which of a brush's tunables each panel shows: Transform, Palette, or Utils. */
const isPaletteField = (name: string, kind: string): boolean => {
  if (kind === "color") return true;
  const n = name.toLowerCase();
  return (
    n.includes("colour") ||
    n.includes("color") ||
    n.includes("material") ||
    n.includes("theme") ||
    n.includes("shader") ||
    n.includes("texture") ||
    n.includes("palette")
  );
};

const isUtilsField = (name: string, kind: string): boolean => {
  const n = name.toLowerCase();
  if (kind === "bool") return true;
  return (
    (n.includes("floor") && !n.includes("height")) ||
    n.includes("roofstyle") ||
    n.includes("building") ||
    n.includes("type") ||
    n.includes("chimney") ||
    n.includes("dormer") ||
    n.includes("clutter") ||
    n.includes("timber") ||
    n.includes("crenel") ||
    n.includes("extra")
  );
};

const PANEL_OF = (name: string, kind: string): SectionPanel => {
  if (isPaletteField(name, kind)) return "colour";
  if (isUtilsField(name, kind)) return "utilities";
  return "tool";
};

const HEADINGS: Readonly<Record<SectionPanel, string>> = {
  tool: "transform",
  colour: "palette",
  utilities: "utils",
};

/**
 * The brush part of a tool panel: the inspected stroke's tunables (changing them is undoable), or, with a brush
 * picked, what its next strokes start with. Null when neither applies.
 */
export function brushSettings(deps: BrushSettingsDeps, panel: SectionPanel) {
  const only = (name: string, field: { readonly kind: string }) => PANEL_OF(name, field.kind) === panel;
  const has = (fields: Readonly<Record<string, { readonly kind: string }>>) =>
    Object.entries(fields).some(([name, field]) => PANEL_OF(name, field.kind) === panel);
  const { world, commands, service } = deps;
  const [first] = deps.selected().filter((eid) => world.exists(eid));
  if (first !== undefined && deps.selected().length === 1) {
    const uid = world.has(first, Piece) ? world.get(first, Piece).stroke : world.uidOf(first);
    const eid = uid === undefined ? undefined : world.eidOf(uid);
    if (eid === undefined || !world.has(eid, Stroke)) return null;
    const stroke = world.get(eid, Stroke);
    const family = service.family(stroke.family);
    const presets = service.presets(stroke.family);
    const hasFields = Boolean(family?.tunables && has(family.tunables.fields));
    const showPresets = panel === "colour" && presets.length > 1;
    if (!hasFields && !showPresets) return null;
    const values = {
      ...service.presetValues(stroke.family, stroke.variant),
      ...((stroke.params ?? {}) as Record<string, unknown>),
    };
    return (
      <>
        <div className="sim-panel__sub">
          {family?.label.toLowerCase()} {HEADINGS[panel]}
        </div>
        {showPresets && (
          <div className="sim-form__row">
            <span className="sim-form__label">theme / material</span>
            <select
              aria-label="Theme / Material"
              value={stroke.variant}
              onChange={(e) => commands.issue("build.setVariant", { uid, variant: e.target.value })}
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        )}
        {hasFields && family?.tunables && (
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
        )}
      </>
    );
  }
  const tool = deps.activeTool();
  const picked = tool === undefined ? undefined : service.toolFamily(tool);
  const family = picked ? service.family(picked.family) : undefined;
  const presets = picked ? service.presets(picked.family) : [];
  const hasFields = Boolean(family?.tunables && has(family.tunables.fields));
  const showPresets = panel === "colour" && presets.length > 1;
  if (!picked || (!hasFields && !showPresets)) return null;
  const values = {
    ...service.presetValues(picked.family, picked.preset),
    ...service.nextParams(picked.family),
  };
  return (
    <>
      <div className="sim-panel__sub">
        {family?.label.toLowerCase()} {HEADINGS[panel]}: next strokes
      </div>
      {showPresets && (
        <div className="sim-form__row">
          <span className="sim-form__label">theme / material</span>
          <select
            aria-label="Theme / Material"
            value={picked.preset}
            onChange={(e) => {
              const target = presets.find((p) => p.id === e.target.value);
              if (target) {
                const targetValues = service.presetValues(picked.family, target.id);
                service.setNextParams(picked.family, targetValues);
              }
            }}
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {hasFields && family?.tunables && (
        <SchemaForm
          schema={family.tunables}
          only={only}
          value={values}
          onChange={(key, value) => service.setNextParams(picked.family, { [key]: value })}
        />
      )}
    </>
  );
}
