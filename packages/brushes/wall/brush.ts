/**
 * A dry stone wall: courses of staggered stones following the ground, interlocking at corners, a flat cap, ivy,
 * and an opening with a lintel where a road crosses (road × wall). WebAssembly lays the same stones faster when
 * the engine has it ("wall.stones").
 */
import {
  accelerator,
  type BrushContext,
  type Crossing,
  inGap,
  type PieceSpec,
  type StrokeView,
} from "@sim/brush-kit";

/** The 12 values per stone the native generator writes (see crates/supersim/sim-native/src/wall.rs). */
export const STONE_VALUES = 12;

/** Lays stones natively: STONE_VALUES numbers per stone (segment, course, index, x, z, …). */
export type NativeStones = (
  points: readonly (readonly [number, number])[],
  seed: number,
  params: {
    readonly height: number;
    readonly thickness: number;
    readonly stoneLength: number;
    readonly jitter: number;
  },
) => Float64Array;

const GAP = 0.03;

const number = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/**
 * A random number in 0..1 for one stone, from the stroke's seed and the stone's place. Moving one point only
 * changes the stones of the segments that moved: everything else keeps its exact look.
 */
function hash(seed: number, a: number, b: number, c: number, salt: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const value of [a, b, c, salt]) {
    h = Math.imul(h ^ (value + 0x7f4a7c15), 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;
  }
  return (h >>> 0) / 4294967296; // XOR can leave the sign bit set: read it unsigned, so 0 <= r < 1
}

export interface WallParams {
  readonly height: number;
  readonly thickness: number;
  /** Courses of stones from the ground up; the top one is the cap. */
  readonly courses: number;
  readonly stoneLength: number;
  readonly jitter: number;
  readonly palette: readonly string[];
  readonly ivy: number;
}

const colourOf = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);

export function wallParams(stroke: Pick<StrokeView, "params">): WallParams {
  const { params } = stroke;
  const height = number(params.height, 1.2, 0.3, 6);
  return {
    height,
    thickness: number(params.thickness, 0.6, 0.2, 2),
    courses: Math.max(2, Math.round(height / 0.3)),
    stoneLength: number(params.stoneLength, 0.55, 0.2, 2),
    ivy: number(params.ivy, 0, 0, 1),
    jitter: number(params.jitter, 0.35, 0, 0.9),
    palette: [
      colourOf(params.colourA, "#a59c8f"),
      colourOf(params.colourB, "#9a9183"),
      colourOf(params.colourC, "#b3aa9c"),
    ],
  };
}

/**
 * Courses of stones along each segment, staggered like laid stone, following the ground, with a wider flat cap.
 * At corners every other course runs on past the joint, so the corner interlocks instead of leaving a gap.
 */
/** Openings are this tall at most (m); a wall lower than OPENING_MIN is simply cut through. */
const OPENING_HEIGHT = 2.4;
const OPENING_MIN = 1.6;

export function generateWall(
  stroke: StrokeView,
  heightAt: (x: number, z: number) => number,
  crossings: readonly Crossing[] = [],
  native?: NativeStones,
): PieceSpec[] {
  const { height, thickness, courses, stoneLength, jitter, palette } = wallParams(stroke);
  const courseHeight = height / courses;
  const pieces: PieceSpec[] = [];
  // Where a road crosses (road × wall → opening): courses up to the opening's top leave a gap, a lintel spans it.
  const openings = crossings.filter((crossing) => crossing.make === "opening");
  const tallEnough = height >= OPENING_MIN;
  const openCourses = tallEnough
    ? Math.max(1, Math.floor(Math.min(OPENING_HEIGHT, height - courseHeight) / courseHeight))
    : courses;
  const { points } = stroke;
  const segments = points.length - 1;

  // The native (WASM) generator lays the same stones; openings still go through the TypeScript one.
  if (native && openings.length === 0) {
    const stones = native(
      points.map(([x, , z]) => [x, z] as const),
      stroke.seed,
      { height, thickness, stoneLength, jitter },
    );
    for (let k = 0; k < stones.length; k += STONE_VALUES) {
      const v = (offset: number) => stones[k + offset] ?? 0;
      const x = v(3);
      const z = v(4);
      pieces.push({
        key: `${v(0)}:${v(1)}:${v(2)}`,
        kind: "box",
        position: [x, heightAt(x, z) + v(5), z],
        rotation: [0, v(6), v(7)],
        scale: [v(8), v(9), v(10)],
        colour: palette[v(11)] ?? "#a59c8f",
      });
    }
    return withIvy(pieces, stroke, heightAt);
  }

  for (let s = 0; s < segments; s++) {
    const a = points[s];
    const b = points[s + 1];
    if (!a || !b) continue;
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const length = Math.hypot(dx, dz);
    if (length < 0.05) continue;
    const ux = dx / length;
    const uz = dz / length;
    const yaw = -Math.atan2(dz, dx);

    for (let course = 0; course < courses; course++) {
      const cap = course === courses - 1;
      // Interlock at inner corners: odd courses reach past the start, even ones past the end.
      const startExtend = s > 0 && course % 2 === 1 ? thickness / 2 : 0;
      const endExtend = s < segments - 1 && course % 2 === 0 ? thickness / 2 : 0;
      const from = -startExtend;
      const to = length + endExtend;
      // Stagger: each course starts half a stone further along.
      let along = from - (course % 2) * stoneLength * 0.5;
      for (let i = 0; along < to; i++) {
        const r = (salt: number) => hash(stroke.seed, s, course, i, salt);
        const stone = stoneLength * (cap ? 1.4 : 1) * (1 - jitter / 2 + jitter * r(1));
        const start = Math.max(along, from);
        const end = Math.min(along + stone, to);
        along += stone;
        const size = end - start - GAP;
        if (size < 0.08) continue;
        if (course < openCourses && inGap(openings, s, start, end, GAP)) continue;
        const middle = (start + end) / 2;
        const x = a[0] + ux * middle;
        const z = a[2] + uz * middle;
        const tall = courseHeight * (cap ? 0.7 : 0.9 + 0.1 * r(2));
        const deep = thickness * (cap ? 1.15 : 0.85 + 0.15 * r(3));
        pieces.push({
          key: `${s}:${course}:${i}`,
          kind: "box",
          position: [x, heightAt(x, z) + course * courseHeight + tall / 2, z],
          rotation: [0, yaw + (r(4) - 0.5) * 0.08, (r(5) - 0.5) * 0.04],
          scale: [size, tall, deep],
          colour: palette[Math.floor(r(6) * palette.length)] ?? "#a59c8f",
        });
      }
    }

    if (!tallEnough) continue;
    for (const opening of openings) {
      if (opening.segment !== s) continue;
      const span = opening.width + stoneLength;
      const [x, z] = opening.point;
      pieces.push({
        key: `lintel:${opening.other}`,
        kind: "box",
        position: [x, heightAt(x, z) + openCourses * courseHeight + courseHeight / 2, z],
        rotation: [0, yaw, 0],
        scale: [span, courseHeight * 0.95, thickness * 1.05],
        colour: palette[1] ?? "#9a9183",
      });
    }
  }
  return withIvy(pieces, stroke, heightAt);
}

const IVY = ["#4f7a3a", "#5d8a43", "#6b9a4c"] as const;

/** Ivy leaves on both faces, more near the ground, swaying a little (plan §3.1.1 "ivy on old walls"). */
function withIvy(
  pieces: PieceSpec[],
  stroke: StrokeView,
  heightAt: (x: number, z: number) => number,
): PieceSpec[] {
  const { ivy, height, thickness } = wallParams(stroke);
  if (ivy <= 0) return pieces;
  const { points } = stroke;
  for (let s = 0; s + 1 < points.length; s++) {
    const a = points[s];
    const b = points[s + 1];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const yaw = -Math.atan2(b[2] - a[2], b[0] - a[0]);
    const nx = -(b[2] - a[2]) / (length || 1);
    const nz = (b[0] - a[0]) / (length || 1);
    const leaves = Math.floor(length * ivy * 7);
    for (let i = 0; i < leaves; i++) {
      const r = (salt: number) => hash(stroke.seed, s, 99, i, salt);
      const t = r(1);
      const side = r(2) < 0.5 ? -1 : 1;
      const up = height * 0.9 * r(3) ** 1.6; // thicker low down
      const out = thickness / 2 + 0.03;
      const x = a[0] + (b[0] - a[0]) * t + nx * out * side;
      const z = a[2] + (b[2] - a[2]) * t + nz * out * side;
      const size = 0.22 + r(4) * 0.25;
      pieces.push({
        key: `ivy:${s}:${i}`,
        kind: "box",
        position: [x, heightAt(x, z) + up + size / 2, z],
        rotation: [0, yaw + (r(5) - 0.5) * 0.5, (r(6) - 0.5) * 0.8],
        scale: [size, size * 0.85, 0.05],
        colour: IVY[Math.floor(r(7) * IVY.length)] ?? "#5d8a43",
        sway: 0.35,
      });
    }
  }
  return pieces;
}

export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
  return generateWall(stroke, ctx.heightAt, ctx.crossings(), accelerator<NativeStones>("wall.stones"));
}
