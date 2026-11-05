export type Point = readonly [number, number, number];
export type ShapeKind = "box" | "sphere" | "cylinder" | "cone" | "pyramid" | "wedge";
export type StrokeShape = "polyline" | "area" | "point";

export interface PieceSpec {
  readonly key: string;
  readonly kind: ShapeKind;
  readonly position: Point;
  readonly rotation?: Point;
  readonly scale?: Point;
  readonly colour: string;
  readonly glow?: number;
  readonly sway?: number;
}

export interface SocketSpec {
  readonly key: string;
  readonly type: string;
  readonly position: Point;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly style?: string;
}

export interface Generated {
  readonly pieces: readonly PieceSpec[];
  readonly sockets?: readonly SocketSpec[];
}

export interface Crossing {
  readonly make: string;
  readonly other: string;
  readonly otherFamily: string;
  readonly segment: number;
  readonly at: number;
  readonly alongSegment: number;
  readonly along: number;
  readonly point: readonly [number, number];
  readonly width: number;
}

export interface StrokeView {
  readonly uid: string;
  readonly family: string;
  readonly variant: string;
  readonly shape: StrokeShape;
  readonly points: readonly Point[];
  readonly params: Readonly<Record<string, unknown>>;
  readonly seed: number;
}

export interface GroundSample {
  x: number;
  z: number;
  distance: number;
  inside: boolean;
  height: number;
  water: number;
  path: number;
  nearestX: number;
  nearestZ: number;
  before(x: number, z: number): number;
  average(radius: number): number;
  falloff(distance: number, reach: number): number;
}

export interface GroundOp {
  readonly along?: "line" | "polyline" | "area";
  readonly before?: boolean;
  reach(params: Readonly<Record<string, unknown>>): number;
  apply(sample: GroundSample, params: Readonly<Record<string, unknown>>): void;
}

export interface FamilyContext {
  heightAt(x: number, z: number): number;
  fieldAt(field: "path" | "water", x: number, z: number): number;
  surfaceLevelAt(field: string, x: number, z: number): number | undefined;
  crossings(): readonly Crossing[];
  nearby(minX: number, minZ: number, maxX: number, maxZ: number): readonly StrokeView[];
  random(): number;
}

export type BrushContext = FamilyContext;

export interface SurfaceSpec {
  readonly key: string;
  readonly points: readonly Point[];
  readonly level: number;
  readonly colour: string;
  readonly opacity?: number;
  readonly roughness?: number;
  readonly field?: string;
}

export interface BrushAnimation {
  readonly pieces: readonly PieceSpec[];
  update(deltaSeconds: number, elapsedSeconds: number): void;
}

export interface BrushModule {
  readonly ground?: GroundOp;
  generate?(
    stroke: StrokeView,
    ctx: FamilyContext,
  ): readonly PieceSpec[] | Generated;
  fill?(
    sockets: readonly SocketSpec[],
    stroke: StrokeView,
    ctx: FamilyContext,
  ): readonly PieceSpec[];
  initialParams?(
    points: readonly Point[],
    ctx: Pick<FamilyContext, "heightAt">,
  ): Record<string, unknown>;
  surfaces?(stroke: StrokeView, ctx: FamilyContext): readonly SurfaceSpec[];
  createAnimation?(stroke: StrokeView, ctx: FamilyContext): BrushAnimation;
}

export function inGap(
  crossings: readonly Crossing[],
  segment: number,
  start: number,
  end: number,
  margin = 0,
): Crossing | undefined {
  const lo = Math.min(start, end);
  const hi = Math.max(start, end);
  return crossings.find((crossing) => {
    if (crossing.segment !== segment) return false;
    const half = crossing.width / 2 + margin;
    const gapLo = crossing.alongSegment - half;
    const gapHi = crossing.alongSegment + half;
    return hi >= gapLo && lo <= gapHi;
  });
}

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

export function along(points: readonly Point[], spacing: number): [number, number][] {
  const out: [number, number][] = [];
  let next = 0;
  let walked = 0;
  for (let index = 0; index + 1 < points.length; index++) {
    const a = points[index];
    const b = points[index + 1];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    while (next <= walked + length + 1e-9) {
      const t = length > 0 ? (next - walked) / length : 0;
      out.push([a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t]);
      next += spacing;
    }
    walked += length;
  }
  const first = points[0];
  if (out.length === 0 && first) out.push([first[0], first[2]]);
  return out;
}

export function insideOutline(points: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i] ?? [0, 0];
    const [xj, zj] = points[j] ?? [0, 0];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

export const num = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
export const str = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);

const accelerators = new Map<string, unknown>();
export function accelerator<T>(name: string): T | undefined {
  return accelerators.get(name) as T | undefined;
}

export function provideAccelerator(name: string, implementation: unknown): void {
  if (implementation === undefined) accelerators.delete(name);
  else accelerators.set(name, implementation);
}
