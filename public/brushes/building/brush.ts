/**
 * A house or keep drawn as its footprint (rectangle or round): walls per floor, a roof (gable, hip, flat, cone),
 * window sockets for the window fillers, a door where a road arrives (road × building), a chimney.
 */
import type { BrushContext, Crossing, Generated, PieceSpec, SocketSpec, StrokeView } from "@sim/brush-kit";
import { fitCircle, fitRect, type Rect, sidesOf } from "./footprint.ts";

export const ROOF_STYLES = ["gable", "hip", "flat", "cone"] as const;
export const WINDOW_STYLES = ["square", "arched", "round"] as const;

const WALL = 0.35;
const TRIM = 0.28;
const WINDOW = { width: 0.9, height: 1.2, sill: 0.9 } as const;
const DOOR = { width: 1.1, height: 2.1 } as const;

type Params = {
  round: boolean;
  floors: number;
  floorHeight: number;
  wallColour: string;
  trimColour: string;
  roofStyle: (typeof ROOF_STYLES)[number];
  roofPitch: number;
  roofColour: string;
  overhang: number;
  windows: boolean;
  windowStyle: (typeof WINDOW_STYLES)[number];
  windowSpacing: number;
  chimney: boolean;
  clutter: boolean;
};

/** The brush loader gives complete params: the tunables' defaults (brush.jsonc) under the stroke's own. */
const paramsOf = (stroke: StrokeView): Params => stroke.params as unknown as Params;

/** Ground height under a footprint: the lowest corner, so no wall floats above a slope. */
const groundOf = (points: readonly [number, number][], heightAt: (x: number, z: number) => number) =>
  Math.min(...points.map(([x, z]) => heightAt(x, z)));

function roofOf(rect: Rect, base: number, p: Params, pieces: PieceSpec[]): number {
  const o = p.overhang;
  const short = rect.halfShort * 2 + o * 2;
  const long = rect.halfLong * 2 + o * 2;
  const rise = Math.tan((p.roofPitch * Math.PI) / 180) * (short / 2);
  // Wedges and pyramids run their length along local z: turn local z onto the long axis.
  const yaw = Math.PI / 2 - rect.angle;
  if (p.roofStyle === "flat") {
    pieces.push({
      key: "roof",
      kind: "box",
      position: [rect.cx, base + 0.15, rect.cz],
      rotation: [0, -rect.angle, 0],
      scale: [rect.halfLong * 2 + 0.2, 0.3, rect.halfShort * 2 + 0.2],
      colour: p.trimColour,
    });
    // Crenellations along the parapet.
    for (const [i, side] of sidesOf(rect).entries()) {
      const count = Math.max(2, Math.floor(side.length / 1.1));
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const x = side.start[0] + (side.end[0] - side.start[0]) * t;
        const z = side.start[1] + (side.end[1] - side.start[1]) * t;
        pieces.push({
          key: `merlon:${i}:${k}`,
          kind: "box",
          position: [x, base + 0.6, z],
          rotation: [0, -side.angle, 0],
          scale: [0.55, 0.6, WALL + 0.05],
          colour: p.wallColour,
        });
      }
    }
    return base + 0.9;
  }
  pieces.push({
    key: "roof",
    kind: p.roofStyle === "gable" ? "wedge" : "pyramid",
    position: [rect.cx, base + rise / 2, rect.cz],
    rotation: [0, yaw, 0],
    scale: [short, rise, p.roofStyle === "gable" ? long : long],
    colour: p.roofColour,
  });
  return base + rise;
}

/**
 * A building from a footprint (plan §3.1.1): walls per floor with trim, a roof, a chimney, and sockets for
 * windows and a door. The door faces a road that reaches the house, if any.
 */
export function generateBuilding(
  stroke: StrokeView,
  heightAt: (x: number, z: number) => number,
  crossings: readonly Crossing[] = [],
): Generated {
  const p = paramsOf(stroke);
  const pieces: PieceSpec[] = [];
  const sockets: SocketSpec[] = [];
  const height = p.floors * p.floorHeight;

  if (p.round) {
    const circle = fitCircle(stroke.points);
    const base = heightAt(circle.cx, circle.cz);
    pieces.push({
      key: "tower",
      kind: "cylinder",
      position: [circle.cx, base + height / 2, circle.cz],
      scale: [circle.radius * 2, height, circle.radius * 2],
      colour: p.wallColour,
    });
    const roofHeight = circle.radius * 1.8 * Math.tan((p.roofPitch * Math.PI) / 180);
    pieces.push({
      key: "roof",
      kind: "cone",
      position: [circle.cx, base + height + roofHeight / 2, circle.cz],
      scale: [(circle.radius + p.overhang) * 2, roofHeight, (circle.radius + p.overhang) * 2],
      colour: p.roofColour,
    });
    const around = Math.max(3, Math.floor((Math.PI * 2 * circle.radius) / p.windowSpacing));
    for (let floor = 0; floor < p.floors && p.windows; floor++) {
      for (let k = 0; k < around; k++) {
        if (floor === 0 && k === 0) continue; // the door's place
        const a = ((k + (floor % 2) * 0.5) / around) * Math.PI * 2;
        const x = circle.cx + Math.cos(a) * (circle.radius + 0.02);
        const z = circle.cz + Math.sin(a) * (circle.radius + 0.02);
        sockets.push({
          key: `w:${floor}:${k}`,
          type: "window",
          position: [x, base + floor * p.floorHeight + WINDOW.sill + WINDOW.height / 2, z],
          yaw: Math.atan2(Math.cos(a), Math.sin(a)),
          width: WINDOW.width * 0.8,
          height: WINDOW.height,
          depth: WALL,
          style: p.windowStyle,
        });
      }
    }
    sockets.push({
      key: "door",
      type: "door",
      position: [circle.cx + circle.radius + 0.02, base + DOOR.height / 2, circle.cz],
      yaw: Math.PI / 2,
      width: DOOR.width,
      height: DOOR.height,
      depth: WALL,
    });
    return { pieces, sockets };
  }

  const rect = fitRect(stroke.points);
  const sides = sidesOf(rect);
  const base = groundOf(
    sides.map((side) => side.start as [number, number]),
    heightAt,
  );
  // Plinth: a stone base that hides the ground meeting the walls on a slope.
  pieces.push({
    key: "plinth",
    kind: "box",
    position: [rect.cx, base - 0.2, rect.cz],
    rotation: [0, -rect.angle, 0],
    scale: [rect.halfLong * 2 + 0.3, 0.8, rect.halfShort * 2 + 0.3],
    colour: "#a59c8f",
  });
  // Which side gets the door: the one a road touches, else the first long side.
  const road = crossings[0];
  const doorSide = road
    ? sides.reduce(
        (best, side, i) =>
          Math.hypot(side.mid[0] - road.point[0], side.mid[1] - road.point[1]) <
          Math.hypot((sides[best]?.mid[0] ?? 0) - road.point[0], (sides[best]?.mid[1] ?? 0) - road.point[1])
            ? i
            : best,
        0,
      )
    : 0;

  sides.forEach((side, i) => {
    pieces.push({
      key: `wall:${i}`,
      kind: "box",
      position: [side.mid[0], base + height / 2, side.mid[1]],
      rotation: [0, -side.angle, 0],
      scale: [side.length + WALL, height, WALL],
      colour: p.wallColour,
    });
    pieces.push({
      key: `corner:${i}`,
      kind: "box",
      position: [side.start[0], base + height / 2, side.start[1]],
      rotation: [0, -side.angle, 0],
      scale: [TRIM + WALL, height + 0.05, TRIM + WALL],
      colour: p.trimColour,
    });
    for (let floor = 1; floor < p.floors; floor++)
      pieces.push({
        key: `band:${i}:${floor}`,
        kind: "box",
        position: [side.mid[0], base + floor * p.floorHeight, side.mid[1]],
        rotation: [0, -side.angle, 0],
        scale: [side.length + WALL + 0.1, 0.16, WALL + 0.1],
        colour: p.trimColour,
      });

    // Sockets on the outside face: windows per floor, the door in the middle of its side.
    const face = (along: number, y: number) =>
      [
        side.start[0] + Math.cos(side.angle) * along + side.normal[0] * (WALL / 2 + 0.02),
        y,
        side.start[1] + Math.sin(side.angle) * along + side.normal[1] * (WALL / 2 + 0.02),
      ] as const;
    if (i === doorSide) {
      sockets.push({
        key: "door",
        type: "door",
        position: face(side.length / 2, base + DOOR.height / 2),
        yaw: Math.atan2(side.normal[0], side.normal[1]),
        width: DOOR.width,
        height: DOOR.height,
        depth: WALL,
      });
      if (p.clutter) {
        // Beside the door, a step out from the wall: which side and how many follow the stroke's seed.
        const flip = stroke.seed % 2 === 0 ? 1 : -1;
        const spot = (along: number, out: number) => {
          const [x, , z] = face(side.length / 2 + along * flip, 0);
          return [x + side.normal[0] * out, z + side.normal[1] * out] as const;
        };
        const [bx, bz] = spot(1.3, 0.45);
        const [cx, cz] = spot(1.95, 0.5);
        const [sx, sz] = spot(-1.25, 0.4);
        pieces.push(
          {
            key: "barrel:0",
            kind: "cylinder",
            position: [bx, base + 0.45, bz],
            scale: [0.6, 0.9, 0.6],
            colour: "#7a5634",
          },
          {
            key: "crate:0",
            kind: "box",
            position: [cx, base + 0.3, cz],
            rotation: [0, 0.4 - side.angle, 0],
            scale: [0.6, 0.6, 0.6],
            colour: "#a07a4e",
          },
          {
            key: "sack:0",
            kind: "sphere",
            position: [sx, base + 0.25, sz],
            scale: [0.55, 0.5, 0.45],
            colour: "#cdb98e",
          },
        );
      }
    }
    if (!p.windows) return;
    const count = Math.floor((side.length - 0.8) / p.windowSpacing);
    for (let floor = 0; floor < p.floors; floor++) {
      for (let k = 0; k < count; k++) {
        const along = (side.length * (k + 1)) / (count + 1);
        // Keep the door clear on its side's ground floor.
        if (floor === 0 && i === doorSide && Math.abs(along - side.length / 2) < DOOR.width) continue;
        sockets.push({
          key: `w:${i}:${floor}:${k}`,
          type: "window",
          position: face(along, base + floor * p.floorHeight + WINDOW.sill + WINDOW.height / 2),
          yaw: Math.atan2(side.normal[0], side.normal[1]),
          width: WINDOW.width,
          height: WINDOW.height,
          depth: WALL,
          style: p.windowStyle,
        });
      }
    }
  });

  const top = roofOf(rect, base + height, p, pieces);
  if (p.chimney && p.roofStyle !== "flat") {
    const along = rect.halfLong * 0.55;
    const x = rect.cx + Math.cos(rect.angle) * along + Math.sin(rect.angle) * rect.halfShort * 0.3;
    const z = rect.cz + Math.sin(rect.angle) * along - Math.cos(rect.angle) * rect.halfShort * 0.3;
    const chimneyTop = top + 0.6;
    const bottom = base + height;
    pieces.push({
      key: "chimney",
      kind: "box",
      position: [x, (chimneyTop + bottom) / 2, z],
      rotation: [0, -rect.angle, 0],
      scale: [0.6, chimneyTop - bottom, 0.6],
      colour: "#9a7b66",
    });
  }
  return { pieces, sockets };
}

export function generate(stroke: StrokeView, ctx: BrushContext): Generated {
  return generateBuilding(stroke, ctx.heightAt, ctx.crossings());
}
