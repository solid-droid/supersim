import type { Commands, Eid, World } from "@sim/core";
import { Piece, Stroke, type BuildService, type Family } from "@sim/plugin-build";
import type { BrushSettingGroup } from "@sim/brush-kit";
import { SchemaForm } from "@sim/ui";
import { Move3d, Palette, SlidersHorizontal, Wrench, type LucideIcon } from "lucide-react";
import { useReducer } from "react";

/** Resolves an icon for a settings group from brush.jsonc */
export function resolveGroupIcon(groupName?: string, iconName?: string): LucideIcon {
  const name = (iconName || "").toLowerCase();
  if (name === "move-3d" || name === "move3d") return Move3d;
  if (name === "palette") return Palette;
  if (name === "wrench") return Wrench;
  if (name === "sliders-horizontal" || name === "sliders") return SlidersHorizontal;

  const g = (groupName || "").toLowerCase();
  if (g.includes("transform") || g.includes("move") || g.includes("scale") || g.includes("size")) return Move3d;
  if (g.includes("palette") || g.includes("color") || g.includes("colour") || g.includes("material")) return Palette;
  if (g.includes("appearance") || g.includes("util") || g.includes("style") || g.includes("prop")) return Wrench;
  return SlidersHorizontal;
}

export interface BrushSettingGroupFormProps {
  readonly build: BuildService;
  readonly world?: World | undefined;
  readonly commands?: Commands | undefined;
  readonly family: Family;
  readonly group: BrushSettingGroup;
  readonly activeTool?: string | undefined;
  readonly selected?: readonly Eid[] | undefined;
}

/** Form body rendered for a setting group defined in brush.jsonc */
export function BrushSettingGroupForm({
  build,
  world,
  commands,
  family,
  group,
  activeTool,
  selected,
}: BrushSettingGroupFormProps) {
  const [, bump] = useReducer((n: number) => n + 1, 0);

  // Check if an existing stroke entity of this family is selected in 3D scene
  const firstSelected = selected && selected.length === 1 && world ? selected[0] : undefined;
  let inspectedStrokeUid: string | undefined;
  let inspectedStrokeEid: Eid | undefined;
  if (firstSelected !== undefined && world && world.exists(firstSelected)) {
    const uid = world.has(firstSelected, Piece)
      ? world.get(firstSelected, Piece).stroke
      : world.uidOf(firstSelected);
    const eid = uid !== undefined ? world.eidOf(uid) : undefined;
    if (eid !== undefined && world.has(eid, Stroke)) {
      const stroke = world.get(eid, Stroke);
      if (stroke.family === family.id) {
        inspectedStrokeUid = uid;
        inspectedStrokeEid = eid;
      }
    }
  }

  const isInspected = inspectedStrokeEid !== undefined && world !== undefined;
  const strokeData = isInspected && inspectedStrokeEid !== undefined && world ? world.get(inspectedStrokeEid, Stroke) : undefined;

  const toolFamily = build.toolFamily(activeTool ?? "");
  const preset = isInspected
    ? (strokeData?.variant ?? "")
    : (toolFamily?.preset ?? family.presets?.[0]?.id ?? "");

  const values: Readonly<Record<string, unknown>> = isInspected
    ? {
        ...build.presetValues(family.id, preset),
        ...((strokeData?.params ?? {}) as Record<string, unknown>),
      }
    : {
        ...build.presetValues(family.id, preset),
        ...build.nextParams(family.id),
      };

  const groupName = group.Group ?? group.group ?? "Settings";

  const handleParamChange = (key: string, value: unknown) => {
    if (isInspected && inspectedStrokeUid && commands) {
      commands.issue(
        "build.setParams",
        { uid: inspectedStrokeUid, params: { [key]: value } },
        { group: `brush:${inspectedStrokeUid}.${key}` },
      );
    } else {
      build.setNextParams(family.id, { [key]: value });
    }
    bump();
  };

  const handleVariantChange = (newVariant: string) => {
    if (isInspected && inspectedStrokeUid && commands) {
      commands.issue("build.setVariant", { uid: inspectedStrokeUid, variant: newVariant });
    } else {
      const targetValues = build.presetValues(family.id, newVariant);
      build.setNextParams(family.id, targetValues);
    }
    bump();
  };

  const presets = build.presets(family.id) ?? [];
  const allGroups = family.settings ?? [];
  const hasPaletteGroup = allGroups.some(
    (g) => (g.Group ?? g.group ?? "").toLowerCase() === "palette",
  );
  const isFirstGroup = allGroups[0] === group;
  const showPresets =
    presets.length > 1 &&
    (groupName.toLowerCase() === "palette" || (!hasPaletteGroup && isFirstGroup));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div className="sim-panel__sub">
        {family.label.toLowerCase()} {groupName.toLowerCase()}
        {!isInspected ? ": next strokes" : ""}
      </div>

      {showPresets && (
        <div className="sim-form__row">
          <span className="sim-form__label">theme / material</span>
          <select
            aria-label="Theme / Material"
            value={preset}
            onChange={(e) => handleVariantChange(e.target.value)}
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {group.options?.map((opt, optIdx) => {
        const hasTransform = opt.data.some(
          (d) => d === "translate" || d === "rotate" || d === "scale",
        );
        const tunableKeys = opt.data.filter(
          (d) => d !== "translate" && d !== "rotate" && d !== "scale",
        );
        const hasTunables = Boolean(
          family.tunables &&
            tunableKeys.some((k) => k in (family.tunables?.fields ?? {})),
        );

        return (
          <div key={optIdx} style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {opt.label && (
              <div
                className="sim-panel__sub"
                style={{ marginTop: optIdx > 0 ? "8px" : "2px", marginBottom: "2px", fontWeight: 600 }}
              >
                {opt.label}
              </div>
            )}

            {/* Transform Controls for Position, Rotation, Scale */}
            {hasTransform && (
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                {opt.data.includes("translate") && (
                  <div className="sim-form__row">
                    <span className="sim-form__label">position</span>
                    <span style={{ fontSize: "11px", color: "var(--sim-sub, #666)" }}>interactive in 3d view</span>
                  </div>
                )}
                {opt.data.includes("rotate") && (
                  <div className="sim-form__row">
                    <span className="sim-form__label">rotation</span>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={5}
                      value={Number(values["rotation"] ?? values["yaw"] ?? 0)}
                      onChange={(e) => handleParamChange("yaw", Number(e.target.value))}
                    />
                    <span style={{ minWidth: "32px", textAlign: "right", fontSize: "12px" }}>
                      {Math.round(Number(values["rotation"] ?? values["yaw"] ?? 0))}°
                    </span>
                  </div>
                )}
                {opt.data.includes("scale") && (
                  <div className="sim-form__row">
                    <span className="sim-form__label">scale</span>
                    <input
                      type="range"
                      min={0.2}
                      max={3}
                      step={0.1}
                      value={Number(values["scale"] ?? 1)}
                      onChange={(e) => handleParamChange("scale", Number(e.target.value))}
                    />
                    <span style={{ minWidth: "32px", textAlign: "right", fontSize: "12px" }}>
                      {Number(values["scale"] ?? 1).toFixed(1)}x
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Tunables defined in family.tunables schema */}
            {hasTunables && family.tunables && (
              <SchemaForm
                schema={family.tunables}
                only={(key) => tunableKeys.includes(key)}
                value={values}
                onChange={handleParamChange}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
