import type { BuildService, PieceSpec, StrokeView } from "@sq/sim-plugin-build";
import { SMALL, trianglesOf } from "@sq/sim-plugin-render/shapes";

type Point = [number, number, number];

/** Canned strokes that show a family's behaviour: a short run, a corner, a T-join and a long run (plan §3.6). */
export function cannedStrokes(x: number, z: number): Point[][] {
  return [
    [
      [x - 12, 0, z - 6],
      [x - 9, 0, z - 6],
    ],
    [
      [x - 4, 0, z - 8],
      [x + 1, 0, z - 8],
      [x + 1, 0, z - 3],
    ],
    [
      [x + 6, 0, z - 8],
      [x + 14, 0, z - 8],
    ],
    [
      [x + 10, 0, z - 8],
      [x + 10, 0, z - 3],
    ],
    [
      [x - 12, 0, z + 2],
      [x + 14, 0, z + 2],
    ],
  ];
}

/** Where a single-point family (a tree, a lamp) is shown: a small cluster. */
const POINTS: Point[][] = [[[-6, 0, 0]], [[0, 0, -3]], [[6, 0, 1]], [[-2, 0, 5]]];
/** Where an area family (a building, a pond) is shown: one square and one long outline. */
const AREAS: Point[][] = [
  [
    [-14, 0, -5],
    [-4, 0, -5],
    [-4, 0, 5],
    [-14, 0, 5],
  ],
  [
    [2, 0, -4],
    [16, 0, -4],
    [16, 0, 3],
    [2, 0, 3],
  ],
];

export interface Cost {
  readonly strokes: number;
  readonly pieces: number;
  /** Triangles drawn for the stage pieces (each piece is one shape). */
  readonly triangles: number;
  /** Average milliseconds to generate every stage stroke once. */
  readonly generateMs: number;
}

/** Triangles per piece as the renderer draws it (small pieces use cheap geometry), worked out once per kind. */
const triangles = new Map<string, number>();
export function trianglesOfPiece(piece: PieceSpec): number {
  const scale = piece.scale ?? [1, 1, 1];
  const small = Math.max(scale[0], scale[1], scale[2]) < SMALL;
  const key = `${piece.kind}:${small}`;
  let count = triangles.get(key);
  if (count === undefined) {
    count = trianglesOf(piece.kind, small);
    triangles.set(key, count);
  }
  return count;
}
/**
 * The test stage: canned strokes of one family and preset, generated apart from the world (nothing is added to it,
 * saved or undone). The Work Bench canvas draws its pieces; changes to the brush or its preset show right away.
 */
export function createStage(build: BuildService) {
  const state: { family: string; preset: string; views: StrokeView[]; pieces: PieceSpec[]; seeds: number } = {
    family: "",
    preset: "",
    views: [],
    pieces: [],
    seeds: 0,
  };
  const listeners = new Set<() => void>();

  const generate = () => {
    state.pieces = build.preview(state.views).flat();
    for (const listener of listeners) listener();
  };

  const show = (family: string, preset: string) => {
    state.family = family;
    state.preset = preset;
    const shape = build.family(family)?.shape ?? "polyline";
    const strokes = shape === "point" ? POINTS : shape === "area" ? AREAS : cannedStrokes(0, 0);
    state.views = strokes.map((points, i) => ({
      uid: `stage-${i}`,
      family,
      variant: preset,
      shape,
      points,
      params: {},
      seed: state.seeds + i + 1,
    }));
    generate();
  };

  return {
    show,
    /** Generates again (the brush's code or its preset changed). */
    refresh(): void {
      if (state.views.length > 0) generate();
    },
    /** Builds the same strokes with other random seeds (stones, trees and clutter land differently). */
    reseed(): void {
      state.seeds += 100;
      if (state.views.length > 0) show(state.family, state.preset);
    },
    clear(): void {
      state.views = [];
      generate();
    },
    get family() {
      return state.family;
    },
    get preset() {
      return state.preset;
    },
    get active() {
      return state.views.length > 0;
    },
    pieces: (): readonly PieceSpec[] => state.pieces,
    /** Called whenever the pieces change; returns a stop function. */
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    cost(): Cost {
      let total = 0;
      for (const piece of state.pieces) total += trianglesOfPiece(piece);
      let generateMs = 0;
      if (state.views.length > 0) {
        const runs = 5;
        const start = performance.now();
        for (let run = 0; run < runs; run++) build.preview(state.views);
        generateMs = (performance.now() - start) / runs;
      }
      return { strokes: state.views.length, pieces: state.pieces.length, triangles: total, generateMs };
    },
  };
}

export type Stage = ReturnType<typeof createStage>;
