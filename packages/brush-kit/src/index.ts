/**
 * The brush kit: what a brush's `brush.ts` imports (docs/supersim/brushes.md). Types for strokes, pieces and the
 * context, and small helpers every brush may share. Kept free of engine internals so brushes stay plain files.
 */
export type {
  Crossing,
  FamilyContext as BrushContext,
  Generated,
  GroundOp,
  GroundSample,
  PieceSpec,
  SocketSpec,
  StrokeView,
} from "@sim/plugin-build";
export { inGap } from "@sim/plugin-build";

export type Point = readonly [number, number, number];

/** A stable random number in 0..1 for (seed, index, salt): the same tree looks the same after every rebuild. */
export function rand(seed: number, index: number, salt: number): number {
  let h = (seed ^ 0x2545f491) >>> 0;
  for (const value of [index, salt]) {
    h = Math.imul(h ^ (value + 0x9e3779b9), 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
  }
  return (h >>> 0) / 4294967296;
}

/** Points every `spacing` metres along a line, its first point included (a lone point gives itself). */
export function along(points: readonly Point[], spacing: number): [number, number][] {
  const out: [number, number][] = [];
  let next = 0;
  let walked = 0;
  for (let s = 0; s + 1 < points.length; s++) {
    const a = points[s];
    const b = points[s + 1];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    while (next <= walked + length + 1e-9) {
      const t = length > 0 ? (next - walked) / length : 0;
      out.push([a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t]);
      next += spacing;
    }
    walked += length;
  }
  const only = points[0];
  if (out.length === 0 && only) out.push([only[0], only[2]]);
  return out;
}

/** Whether (x, z) is inside a closed outline of [x, z] points (even-odd rule). */
export function insideOutline(points: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i] ?? [0, 0];
    const [xj, zj] = points[j] ?? [0, 0];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** A number param, or the fallback when it's missing or not a number. */
export const num = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
/** A string param (colours, kinds), or the fallback. */
export const str = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);

/**
 * Faster versions of brush algorithms, when the engine has them (e.g. "wall.stones" in WebAssembly). A brush asks
 * and falls back to its own TypeScript when there's none: the result must be the same either way.
 */
const accelerators = new Map<string, unknown>();
export function accelerator<T>(name: string): T | undefined {
  return accelerators.get(name) as T | undefined;
}
/** For the engine: offer (or, with undefined, take back) an accelerator. */
export function provideAccelerator(name: string, implementation: unknown): void {
  if (implementation === undefined) accelerators.delete(name);
  else accelerators.set(name, implementation);
}

/** What a brush's brush.ts exports (its other exports are for other brushes to reuse). */
export interface BrushModule {
  /** Socket fillers (brush.jsonc has "fills") export fill instead of generate. */
  fill?(
    sockets: readonly import("@sim/plugin-build").SocketSpec[],
    stroke: import("@sim/plugin-build").StrokeView,
    ctx: import("@sim/plugin-build").FamilyContext,
  ): readonly import("@sim/plugin-build").PieceSpec[];
  generate?(
    stroke: import("@sim/plugin-build").StrokeView,
    ctx: import("@sim/plugin-build").FamilyContext,
  ): readonly import("@sim/plugin-build").PieceSpec[] | import("@sim/plugin-build").Generated;
  initialParams?(
    points: readonly Point[],
    ctx: Pick<import("@sim/plugin-build").FamilyContext, "heightAt">,
  ): Record<string, unknown>;
  readonly ground?: import("@sim/plugin-build").GroundOp;
}

/** One tunable in brush.jsonc. */
export interface TunableData {
  readonly type: "float" | "int" | "bool" | "color" | "string" | "enum" | "json";
  readonly default: unknown;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly options?: readonly string[];
  readonly label?: string;
  readonly description?: string;
}

/** One option inside a setting group in brush.jsonc. */
export interface BrushSettingOption {
  readonly label?: string;
  readonly data: readonly string[];
}

/** One setting group in brush.jsonc (e.g. Transform, Palette, Appearance). */
export interface BrushSettingGroup {
  readonly Group?: string;
  readonly group?: string;
  readonly icon?: string;
  readonly Description?: string;
  readonly description?: string;
  readonly options?: readonly BrushSettingOption[];
}

/** brush.jsonc */
export interface BrushData {
  readonly label: string;
  /** A lucide icon name, e.g. "brick-wall". */
  readonly icon?: string;
  readonly group?: string;
  /** Drawn brushes: how they're drawn. */
  readonly shape?: "polyline" | "area" | "point";
  /** Socket fillers: the socket type they fill ("window", "door"); they draw nothing themselves. */
  readonly fills?: string;
  readonly spacing?: number;
  readonly material?: string;
  readonly reactions?: readonly { readonly with: string; readonly make: string }[];
  readonly settings?: readonly BrushSettingGroup[];
  readonly tunables?: Readonly<Record<string, TunableData>>;
  readonly presets?: readonly {
    readonly id: string;
    readonly label: string;
    readonly values: Readonly<Record<string, unknown>>;
  }[];
}
