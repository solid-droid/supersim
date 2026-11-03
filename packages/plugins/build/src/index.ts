import { defineComponent, defineEvent, type PluginEntry, type Result } from "@sim/core";
import type { ShapeKind } from "@sim/plugin-render";
import { type Fields, type Infer, type StructSchema, s } from "@sim/schema";
import type { LucideIcon } from "lucide-react";
import type { SpatialIndex } from "./spatial.ts";

export { crossingsOf, inGap } from "./reactions.ts";
export type { SpatialIndex } from "./spatial.ts";

/** How a stroke is drawn: a line of points, a closed area, or a single point (plan §3.1.1). */
export const STROKE_SHAPES = ["polyline", "area", "point"] as const;
export type StrokeShape = (typeof STROKE_SHAPES)[number];

/**
 * What the builder authors: a family (wall, path, fence…) drawn as points. Saved in world.jsonc; everything you
 * see is generated from it. `revision` changes with every edit, so the rebuild scheduler knows what is stale.
 */
export const Stroke = defineComponent(
  "Stroke",
  s.struct({
    family: s.string(""),
    variant: s.string(""),
    shape: s.enumOf(STROKE_SHAPES, "polyline"),
    points: s.list(s.vec3([0, 0, 0], { unit: "m" })),
    params: s.json({}),
    seed: s.int(0),
    revision: s.int(0),
  }),
);
export type StrokeValue = Infer<typeof Stroke.schema>;

/** A generated piece of a stroke (a post, a rail, a wall block). Rebuilt from the stroke, so never saved. */
export const Piece = defineComponent("Piece", s.struct({ stroke: s.string(""), key: s.string("") }), {
  transient: true,
});

/** One thing a family generates: drawn as a shape for now (meshes come with the asset pipeline). */
export interface PieceSpec {
  /** Stable within the stroke: the same key across rebuilds keeps the same entity (only changed pieces update). */
  readonly key: string;
  readonly kind: ShapeKind;
  /** The piece's centre (m); rotation turns it about its centre. */
  readonly position: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number];
  readonly scale?: readonly [number, number, number];
  readonly colour: string;
  /** Lights up at night (0..1): window glass, lamps. */
  readonly glow?: number;
  /** Moves in the wind (0..1): leaves, flowers, flags. */
  readonly sway?: number;
  /** Casts a shadow (default yes; the stroke's "shadows" setting turns it off). */
  readonly shadow?: boolean;
}

/** A stroke as a family sees it. */
export interface StrokeView {
  readonly uid: string;
  readonly family: string;
  readonly variant: string;
  readonly shape: StrokeShape;
  readonly points: readonly (readonly [number, number, number])[];
  readonly params: Readonly<Record<string, unknown>>;
  readonly seed: number;
}

export interface FamilyContext {
  /** Ground height (m) at a world point. */
  heightAt(x: number, z: number): number;
  /** Other strokes near a box on the ground (to join walls, stop fences at roads…). */
  nearby(minX: number, minZ: number, maxX: number, maxZ: number): readonly StrokeView[];
  /** Random numbers seeded by the stroke, so a rebuild gives the same result. */
  random(): number;
  /** Where strokes this family reacts to cross the stroke being generated (its `reactions`), along it. */
  crossings(): readonly Crossing[];
}

/** "When a stroke of family `with` crosses mine, make `make` there" (e.g. road × wall → opening). */
export interface ReactionRule {
  readonly with: string;
  readonly make: string;
}

/** One place where a reacted-to stroke crosses the stroke being generated. */
export interface Crossing {
  readonly make: string;
  readonly other: string;
  readonly otherFamily: string;
  /** Which segment of this stroke, how far along it (0..1 and metres), and how far along the whole stroke. */
  readonly segment: number;
  readonly at: number;
  readonly alongSegment: number;
  readonly along: number;
  readonly point: readonly [number, number];
  /** Width of the gap to leave (m): the other stroke's width, wider when it crosses at a slant. */
  readonly width: number;
}

/** A typed slot a generator leaves for others to fill: a window in a wall, a door in a building. */
export interface SocketSpec {
  readonly key: string;
  readonly type: string;
  /**
   * Centre of the opening (m) on the outside face, its turn about y (local +z points out of the wall, local +x
   * along it), and the opening's size and the wall's depth.
   */
  readonly position: readonly [number, number, number];
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  /** Variant asked for (e.g. "arched"), if the generator has a preference. */
  readonly style?: string;
}

/** What a generator makes: pieces, and sockets for fillers. */
export interface Generated {
  readonly pieces: readonly PieceSpec[];
  readonly sockets?: readonly SocketSpec[];
}

/** Fills sockets of one type (plan §3.1.1: socket filler plugins). Its pieces join the stroke's pieces. */
export interface Filler {
  readonly type: string;
  fill(sockets: readonly SocketSpec[], stroke: StrokeView, ctx: FamilyContext): readonly PieceSpec[];
}

/** A kind of thing you draw (plan §3.1.1). Families are added by plugins through the "build" service. */
export interface Family {
  readonly id: string;
  readonly label: string;
  /** Tool icon and group in the toolbox (default: a fence in "structure"). */
  readonly icon?: LucideIcon;
  readonly group?: string;
  readonly shape: StrokeShape;
  readonly settings?: readonly import("@sim/brush-kit").BrushSettingGroup[];
  /** What can be tuned (in the Work Bench) and its defaults; generators read the values from `stroke.params`. */
  readonly tunables?: StructSchema<Fields>;
  /** Built-in presets (read-only references; the first is the default). A stroke's variant names its preset. */
  readonly presets?: readonly {
    readonly id: string;
    readonly label: string;
    readonly values: Readonly<Record<string, unknown>>;
  }[];
  /** Points closer than this (m) while drawing are skipped. */
  readonly spacing?: number;
  /** Params a new stroke starts with (e.g. a flatten brush takes the ground height where drawing began). */
  initialParams?(points: StrokeView["points"], ctx: Pick<FamilyContext, "heightAt">): Record<string, unknown>;
  /** What it's made of, for sounds and effects: "stone", "wood", "earth", "plant", "water", "cloth"… */
  readonly material?: string;
  /** Strokes of other families this one reacts to where they cross it. */
  readonly reactions?: readonly ReactionRule[];
  /** Terrain brushes: how the stroke reshapes the ground (the terrain applies it). */
  readonly ground?: GroundOp;
  generate(stroke: StrokeView, ctx: FamilyContext): readonly PieceSpec[] | Generated;
}

/**
 * How a terrain brush changes the ground, one sample (1 m apart) at a time, in stroke order. The terrain fills in
 * the sample (where it is, how far from the stroke) and the brush writes the new height and masks.
 */
export interface GroundOp {
  /** "line": distance to the drawn line; "area": the closed outline (with `inside`). Default "line". */
  readonly along?: "line" | "area";
  /** How far (m) from the line or outline it changes the ground. */
  reach(params: Readonly<Record<string, unknown>>): number;
  /** Reads the heights from before this stroke (smoothing, levelling across a road). */
  readonly before?: boolean;
  apply(sample: GroundSample, params: Readonly<Record<string, unknown>>): void;
}

export interface GroundSample {
  readonly x: number;
  readonly z: number;
  /** The ground height here (m): write the new one. */
  height: number;
  /** Path (worn track) and water masks, 0..1: write to paint them. */
  path: number;
  water: number;
  /** Distance (m) to the line, or to the outline's edge. */
  readonly distance: number;
  /** Area brushes: whether the sample is inside the outline. */
  readonly inside: boolean;
  /** The closest point on the line. */
  readonly nearestX: number;
  readonly nearestZ: number;
  /** Smooth 1 → 0 between distance 0 and `reach`. */
  falloff(distance: number, reach: number): number;
  /** Height before this stroke at a point (needs `before`). */
  before(x: number, z: number): number;
  /** Mean height before this stroke within `cells` samples around here (needs `before`). */
  average(cells: number): number;
}

/** A named set of tunable values for a family. Built-ins are read-only; copies live in the project settings. */
export interface Preset {
  readonly id: string;
  readonly family: string;
  readonly label: string;
  readonly values: Readonly<Record<string, unknown>>;
  readonly builtIn?: boolean;
}

/** The "build" service. */
export interface BuildService {
  /** A family's presets: built-ins first, then the project's copies. */
  presets(family: string): readonly Preset[];
  /** Copies a preset under a new name (undoable, saved with the project); returns the new preset's id. */
  copyPreset(family: string, from: string, label: string): Result<string, string>;
  /** Changes one value of a copied preset; every stroke using it rebuilds. */
  setPresetValue(family: string, preset: string, key: string, value: unknown): Result<void, string>;
  removePreset(preset: string): Result<void, string>;
  /** The params a stroke of this family and preset would generate with (before its own params). */
  presetValues(family: string, preset: string): Record<string, unknown>;
  addFamily(family: Family): () => void;
  /** Params the next strokes of a family start with (the dock's height and colour while its tool is picked). */
  nextParams(family: string): Readonly<Record<string, unknown>>;
  setNextParams(family: string, params: Readonly<Record<string, unknown>>): void;
  /** The family and preset a build tool draws, if the tool is one. */
  toolFamily(tool: string): { readonly family: string; readonly preset: string } | undefined;
  /**
   * Strokes as they would be built, without touching the world: each one's pieces (centres, as generated), with
   * the others as neighbours. The Work Bench stage draws these.
   */
  preview(strokes: readonly StrokeView[]): readonly (readonly PieceSpec[])[];
  /** Adds a socket filler (windows, doors…); every stroke rebuilds so its sockets get filled. */
  addFiller(filler: Filler): () => void;
  family(id: string): Family | undefined;
  families(): readonly Family[];
  /** Called when families are added, replaced or removed (e.g. a brush file was edited). */
  subscribeFamilies(listener: () => void): () => void;
  /** Strokes by where their segments run. */
  readonly spatial: SpatialIndex;
  /** Strokes waiting to be rebuilt (0 when everything shown is current). */
  pending(): number;
  /** Strokes overlapping a box rebuild (the ground under them changed, so they follow it). */
  touch(minX: number, minZ: number, maxX: number, maxZ: number): void;
  /**
   * Adds a params adjuster: given a stroke (uid, family) and its params, returns changes on top (ageing makes
   * walls mossier). Every stroke rebuilds when one is added; call `refresh` when its answers change.
   */
  addAdjuster(
    adjust: (
      uid: string,
      family: string,
      params: Readonly<Record<string, unknown>>,
    ) => Record<string, unknown> | undefined,
  ): () => void;
  /** Rebuilds the given strokes (an adjuster's answer for them changed). */
  refresh(uids: readonly string[]): void;
}

/** Sent after a stroke's pieces were rebuilt: what sound, dust and other feel effects react to. */
export const PiecesBuilt = defineEvent(
  "build.piecesBuilt",
  s.struct({
    stroke: s.string(""),
    added: s.int(0),
    updated: s.int(0),
    removed: s.int(0),
    /** What it's made of (the family's material): which sound to play. */
    material: s.string(""),
    /** Where (m): the middle of the stroke. */
    x: s.float(0),
    z: s.float(0),
  }),
);

/** Strokes, the rebuild scheduler and the families' drawing tools (plan §3.1.1, architecture §7). */
export { baseOf } from "./base.ts";
export { applyPerformance, PERFORMANCE_FIELDS, withPerformance } from "./performance.ts";

export const buildPlugin: PluginEntry = {
  manifest: { id: "build", version: "0.1.0", runs: "both" },
  load: async () => (await import("./plugin.tsx")).buildModule,
};
