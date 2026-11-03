import { type Commands, type Eid, Transform, type World } from "@sim/core";
import { Shape } from "@sim/plugin-render";
import { Minus, Plus } from "lucide-react";
import { useEffect, useReducer } from "react";

/** Soft colours to pick from (the calm Tiny Glade palette, plus a few darker and brighter ones). */
export const PALETTE = [
  "#d9c7b0",
  "#c0705a",
  "#8f9a86",
  "#e8d9c2",
  "#9fb8c8",
  "#c9b79c",
  "#b4a7d6",
  "#6f5a46",
  "#f2efe8",
  "#e0b85a",
] as const;

/** One thing the dock changes: how tall it is and what colour. */
export interface QuickTarget {
  /** What it acts on, said plainly: "the selected shape", "the next wall". */
  readonly label: string;
  readonly height?: {
    readonly value: number;
    readonly step: number;
    readonly min: number;
    readonly max: number;
    readonly unit: string;
    set(value: number): void;
  };
  readonly scale?: {
    readonly value: number;
    readonly step: number;
    readonly min: number;
    readonly max: number;
    set(value: number): void;
  };
  readonly rotation?: {
    readonly value: number;
    readonly step: number;
    readonly min: number;
    readonly max: number;
    set(value: number): void;
  };
  readonly colour?: { readonly value: string; set(colour: string): void };
}

/** The bit of the build service the dock uses (looked up by name: the gm tools don't depend on the build plugin). */
export interface BuildLike {
  family(
    id: string,
  ): { readonly tunables?: { readonly fields: Readonly<Record<string, FieldLike>> } } | undefined;
  presetValues(family: string, preset: string): Record<string, unknown>;
  nextParams(family: string): Readonly<Record<string, unknown>>;
  setNextParams(family: string, params: Readonly<Record<string, unknown>>): void;
  toolFamily(tool: string): { readonly family: string; readonly preset: string } | undefined;
}
interface FieldLike {
  readonly kind: string;
  readonly meta: { readonly min?: number; readonly max?: number; readonly unit?: string };
}

/** Lighter or darker by a little (stones of one wall shouldn't all match). */
function shade(hex: string, amount: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) =>
    Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * (1 + amount))))
      .toString(16)
      .padStart(2, "0");
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

/** How a family is tall ("height" in metres, else "floors") and coloured (its colour tunables). */
export function familyKnobs(fields: Readonly<Record<string, FieldLike>>) {
  const heightKey = ["height", "floors"].find(
    (key) => fields[key]?.kind === "float" || fields[key]?.kind === "int",
  );
  const colourKeys = Object.keys(fields).filter((key) => fields[key]?.kind === "color");
  // Walls have several stone colours (colourA, colourB…): they get shades of the pick. Else the first colour.
  const shaded = colourKeys.filter((key) => /^colour[A-Z]$/.test(key));
  return { heightKey, colourKeys: shaded.length > 1 ? shaded : colourKeys.slice(0, 1) };
}

export function colourParams(keys: readonly string[], colour: string): Record<string, string> {
  const shades = [0, -0.07, 0.07, -0.14];
  return Object.fromEntries(
    keys.map((key, i) => [key, keys.length > 1 ? shade(colour, shades[i % 4] ?? 0) : colour]),
  );
}

export interface QuickDeps {
  readonly world: World;
  readonly commands: Commands;
  selected(): readonly Eid[];
  editable(eid: Eid): boolean;
  /** The stroke uid, family and variant a generated piece belongs to. */
  strokeOf(
    eid: Eid,
  ):
    | { readonly uid: string; readonly family: string; readonly variant: string; readonly params: object }
    | undefined;
  build(): BuildLike | undefined;
  activeTool(): string | undefined;
  /** What the next hand-placed shape gets (a shape tool is picked). */
  readonly nextShape: { colour: string | undefined; height: number; scale?: number; rotation?: number };
  isShapeTool(tool: string): boolean;
}

/** What the dock acts on: the selection first, else the picked tool's next placements. */
export function quickTarget(deps: QuickDeps): QuickTarget | undefined {
  const { world, commands } = deps;
  const eids = deps.selected().filter((eid) => world.exists(eid));
  const shapes = eids.filter(deps.editable);
  if (shapes.length > 0) {
    const first = shapes[0] as Eid;
    const t = world.get(first, Transform);
    return {
      label: shapes.length > 1 ? `the ${shapes.length} selected shapes` : "the selected shape",
      height: {
        value: t.scale[1] ?? 1,
        step: 0.25,
        min: 0.1,
        max: 40,
        unit: "m",
        set(value) {
          for (const eid of shapes) {
            const uid = world.uidOf(eid);
            const tr = world.get(eid, Transform);
            commands.issue(
              "gm.transform",
              { uid, position: tr.position, rotation: tr.rotation, scale: [tr.scale[0], value, tr.scale[2]] },
              { group: `quick:height:${uid}` },
            );
          }
        },
      },
      scale: {
        value: Math.max(t.scale[0], t.scale[2]),
        step: 0.25,
        min: 0.1,
        max: 20,
        set(value) {
          for (const eid of shapes) {
            const uid = world.uidOf(eid);
            const tr = world.get(eid, Transform);
            commands.issue(
              "gm.transform",
              { uid, position: tr.position, rotation: tr.rotation, scale: [value, tr.scale[1], value] },
              { group: `quick:scale:${uid}` },
            );
          }
        },
      },
      rotation: {
        value: t.rotation[1] ?? 0,
        step: Math.PI / 12,
        min: -Math.PI * 2,
        max: Math.PI * 2,
        set(value) {
          for (const eid of shapes) {
            const uid = world.uidOf(eid);
            const tr = world.get(eid, Transform);
            commands.issue(
              "gm.transform",
              { uid, position: tr.position, rotation: [tr.rotation[0], value, tr.rotation[2]], scale: tr.scale },
              { group: `quick:rot:${uid}` },
            );
          }
        },
      },
      colour: {
        value: world.get(first, Shape).colour,
        set(colour) {
          for (const eid of shapes) {
            const uid = world.uidOf(eid);
            commands.issue(
              "gm.setShape",
              { uid, ...world.get(eid, Shape), colour },
              { group: `quick:colour:${uid}` },
            );
          }
        },
      },
    };
  }
  const build = deps.build();
  const stroke = eids.length > 0 ? deps.strokeOf(eids[0] as Eid) : undefined;
  if (stroke && build) {
    const values = { ...build.presetValues(stroke.family, stroke.variant), ...stroke.params } as Record<
      string,
      unknown
    >;
    return knobs(build, stroke.family, `the selected ${stroke.family}`, values, (params) =>
      commands.issue(
        "build.setParams",
        { uid: stroke.uid, params },
        { group: `quick:${stroke.uid}:${Object.keys(params)[0]}` },
      ),
    );
  }
  const tool = deps.activeTool();
  if (!tool) return undefined;
  if (deps.isShapeTool(tool)) {
    const next = deps.nextShape;
    return {
      label: "the next shape you place",
      height: {
        value: next.height,
        step: 0.25,
        min: 0.1,
        max: 40,
        unit: "m",
        set(v) {
          next.height = v;
        },
      },
      scale: {
        value: next.scale ?? 1,
        step: 0.25,
        min: 0.1,
        max: 20,
        set(v) {
          next.scale = v;
        },
      },
      rotation: {
        value: next.rotation ?? 0,
        step: Math.PI / 12,
        min: -Math.PI * 2,
        max: Math.PI * 2,
        set(v) {
          next.rotation = v;
        },
      },
      colour: {
        value: next.colour ?? "",
        set(c) {
          next.colour = c;
        },
      },
    };
  }
  const drawn = build?.toolFamily(tool);
  if (!build || !drawn) return undefined;
  const values = { ...build.presetValues(drawn.family, drawn.preset), ...build.nextParams(drawn.family) };
  return knobs(build, drawn.family, `the next ${drawn.family} you draw`, values, (params) =>
    build.setNextParams(drawn.family, params),
  );
}

function knobs(
  build: BuildLike,
  family: string,
  label: string,
  values: Record<string, unknown>,
  set: (params: Record<string, unknown>) => void,
): QuickTarget | undefined {
  const fields = build.family(family)?.tunables?.fields ?? {};
  const { heightKey, colourKeys } = familyKnobs(fields);
  const field = heightKey ? fields[heightKey] : undefined;
  const target: { -readonly [K in keyof QuickTarget]: QuickTarget[K] } = { label };
  if (heightKey && field) {
    const floors = field.kind === "int";
    target.height = {
      value: Number(values[heightKey] ?? 1),
      step: floors ? 1 : 0.2,
      min: field.meta.min ?? 0,
      max: field.meta.max ?? 100,
      unit: floors ? " floors" : (field.meta.unit ?? ""),
      set: (value) => set({ [heightKey]: value }),
    };
  }
  if (colourKeys.length > 0)
    target.colour = {
      value: String(values[colourKeys[0] as string] ?? ""),
      set: (c) => set(colourParams(colourKeys, c)),
    };
  return target.height || target.colour ? target : undefined;
}

/** The colour panel or the height panel: for what is inspected, or what the picked tool places next. */
export function QuickBar({
  part,
  target,
  subscribe,
}: {
  readonly part: "colour" | "height";
  target(): QuickTarget | undefined;
  subscribe(fn: () => void): () => void;
}) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribe(bump), [subscribe]);
  useEffect(() => {
    const timer = setInterval(bump, 250);
    return () => clearInterval(timer);
  }, []);
  const current = target();
  const height = part === "height" ? current?.height : undefined;
  const scale = part === "height" ? current?.scale : undefined;
  const rotation = part === "height" ? current?.rotation : undefined;
  const colour = part === "colour" ? current?.colour : undefined;
  if (!current || (!height && !scale && !rotation && !colour))
    return (
      <div className="files__note">
        {current
          ? `${current.label} has no ${part === "height" ? "transform" : "palette"} settings to change.`
          : `Inspect something, or pick a tool, to choose its settings here.`}
      </div>
    );
  const nudge = (direction: 1 | -1) => {
    if (!height) return;
    const next = Math.round((height.value + direction * height.step) / height.step) * height.step;
    height.set(Math.min(height.max, Math.max(height.min, Number(next.toFixed(3)))));
    bump();
  };
  return (
    <div className="gm-quick">
      <div className="sim-panel__sub">{current.label}</div>
      {height && (
        <div className="gm-quick__height">
          <span className="sim-form__label">height</span>
          <button
            type="button"
            aria-label="Shorter"
            onClick={() => nudge(-1)}
            disabled={height.value <= height.min}
          >
            <Minus size={16} />
          </button>
          <span className="gm-quick__value">
            {Number(height.value.toFixed(2))}
            {height.unit}
          </span>
          <button
            type="button"
            aria-label="Taller"
            onClick={() => nudge(1)}
            disabled={height.value >= height.max}
          >
            <Plus size={16} />
          </button>
        </div>
      )}
      {scale && (
        <div className="gm-quick__height">
          <span className="sim-form__label">scale</span>
          <button
            type="button"
            aria-label="Smaller"
            onClick={() => {
              const next = Math.round((scale.value - scale.step) / scale.step) * scale.step;
              scale.set(Math.min(scale.max, Math.max(scale.min, Number(next.toFixed(3)))));
              bump();
            }}
            disabled={scale.value <= scale.min}
          >
            <Minus size={16} />
          </button>
          <span className="gm-quick__value">{Number(scale.value.toFixed(2))}x</span>
          <button
            type="button"
            aria-label="Larger"
            onClick={() => {
              const next = Math.round((scale.value + scale.step) / scale.step) * scale.step;
              scale.set(Math.min(scale.max, Math.max(scale.min, Number(next.toFixed(3)))));
              bump();
            }}
            disabled={scale.value >= scale.max}
          >
            <Plus size={16} />
          </button>
        </div>
      )}
      {rotation && (
        <div className="gm-quick__height">
          <span className="sim-form__label">rotation</span>
          <button
            type="button"
            aria-label="Rotate left"
            onClick={() => {
              const next = rotation.value - rotation.step;
              rotation.set(next);
              bump();
            }}
          >
            <Minus size={16} />
          </button>
          <span className="gm-quick__value">
            {Math.round(((rotation.value * 180) / Math.PI) % 360)}°
          </span>
          <button
            type="button"
            aria-label="Rotate right"
            onClick={() => {
              const next = rotation.value + rotation.step;
              rotation.set(next);
              bump();
            }}
          >
            <Plus size={16} />
          </button>
        </div>
      )}
      {colour && (
        <div className="gm-quick__palette">
          {PALETTE.map((swatch) => (
            <button
              key={swatch}
              type="button"
              aria-label={`Colour ${swatch}`}
              aria-pressed={colour.value.toLowerCase() === swatch}
              style={{ background: swatch }}
              onClick={() => {
                colour.set(swatch);
                bump();
              }}
            />
          ))}
          <input
            type="color"
            aria-label="Any colour"
            title="Any colour"
            value={/^#[0-9a-f]{6}$/i.test(colour.value) ? colour.value : "#d9c7b0"}
            onChange={(e) => {
              colour.set(e.target.value);
              bump();
            }}
          />
        </div>
      )}
    </div>
  );
}
