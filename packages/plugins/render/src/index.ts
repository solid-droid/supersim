import { defineComponent, type Eid, type PluginEntry } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import type * as THREE from "three/webgpu";

/** What the app provides as the "host.view" service: where to draw and how big it is. */
export interface ViewHost {
  readonly canvas: HTMLCanvasElement;
  pixelRatio(): number;
  /** Calls `listener` now and whenever the canvas changes size; returns a stop function. */
  onResize(listener: () => void): () => void;
}

/**
 * The three.js layer for fine detail (grass, flower heads, small stones): drawn in the main view, skipped by extra
 * views of the scene such as water reflections, where it costs a lot and nobody can see it.
 */
export const DETAIL_LAYER = 1;

export const SHAPE_KINDS = ["box", "sphere", "cylinder", "cone", "pyramid", "wedge"] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

/** A simple shape drawn for an entity with a Transform (instanced: one draw call per kind). */
export const Shape = defineComponent(
  "Shape",
  s.struct({
    kind: s.enumOf(SHAPE_KINDS, "box"),
    colour: s.color("#d9c7b0"),
    /** How much it lights up when it's dark (window glass, lamps): 0..1, scaled by the render glow level. */
    glow: s.float(0, { min: 0, max: 1 }),
    /** How much wind moves it (0..1): leaves, flowers, cloth. */
    sway: s.float(0, { min: 0, max: 1 }),
    /** Casts a shadow (a brush's "shadows" switch turns it off for a whole stroke). Small shapes never do. */
    shadow: s.bool(true),
  }),
);

/**
 * Shapes smaller than this (m, largest side: flower heads, stones, leaves) are "small": drawn with cheap geometry,
 * no shadows, and thinned by a brush's detail setting.
 */
export const SMALL = 0.35;

/** The "render" service other plugins use to add things to the scene and to pick what's under the pointer. */
export interface RenderService {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGPURenderer;
  /** Which GPU API is in use once started. */
  backend: "starting" | "webgpu" | "webgl2";
  /** The graphics chip in use, as the browser names it (vendor, architecture), once started; "" if unknown. */
  adapter: string;
  /**
   * World position (metres) of the scene's origin. Scene coordinates = world − origin, so whatever is drawn stays
   * near zero where 32-bit GPU floats are precise, even kilometres from the start (origin rebasing).
   */
  readonly origin: { readonly x: number; readonly z: number };
  /** Moves the origin; listeners shift whatever they placed in the scene by the change. */
  moveOrigin(x: number, z: number): void;
  /** Called with the change (dx, dz) each time the origin moves; returns a stop function. */
  onOriginMove(listener: (dx: number, dz: number) => void): () => void;
  /** The entity drawn under a point of the canvas (client pixels), if any. */
  pick(clientX: number, clientY: number): Eid | undefined;
  /** Where a point of the canvas hits the ground (y = 0), in world metres. */
  pickGround(clientX: number, clientY: number): { readonly x: number; readonly z: number } | undefined;
  /** Entities drawn highlighted (the selection). */
  highlight(eids: readonly Eid[]): void;
  /** How strongly glowing shapes glow now (0 by day, 1 at night: the sky sets it). */
  setGlow(level: number): void;
  /** Stops drawing the world while another workspace covers it (the simulation keeps running). */
  setPaused(paused: boolean): void;
  /** Replaces how a frame is drawn (a post-processing pipeline); undefined draws the scene directly again. */
  setDraw(draw: (() => void) | undefined): void;
}

export const renderPlugin: PluginEntry = {
  manifest: { id: "render", version: "0.1.0", needs: ["host"], runs: "client" },
  load: async () => (await import("./plugin.ts")).renderModule,
};
