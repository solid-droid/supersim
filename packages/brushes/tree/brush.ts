/** Trees along a line (oak, pine, birch), each one varied by its own random numbers. */
import { along, type BrushContext, type PieceSpec, rand, type StrokeView } from "@sim/brush-kit";

interface TreeLook {
  readonly species: string;
  readonly height: number;
  readonly leaves: string;
  readonly trunk: string;
}

/** One tree at (x, y, z), its size and shape varied by its own random numbers. */
function tree(
  key: string,
  x: number,
  y: number,
  z: number,
  look: TreeLook,
  r: (salt: number) => number,
): PieceSpec[] {
  const h = look.height * (0.8 + r(1) * 0.4);
  const lean = (r(2) - 0.5) * 0.08;
  const pine = look.species === "pine";
  const birch = look.species === "birch";
  const trunkHeight = pine ? h * 0.35 : h * 0.45;
  const trunkWidth = birch ? 0.18 : 0.3 + h * 0.02;
  const pieces: PieceSpec[] = [
    {
      key: `${key}:trunk`,
      kind: "cylinder",
      position: [x, y + trunkHeight / 2, z],
      rotation: [lean, 0, -lean],
      scale: [trunkWidth, trunkHeight, trunkWidth],
      colour: birch ? "#e8e2d6" : look.trunk,
      sway: 0.05,
    },
  ];
  if (pine) {
    for (let tier = 0; tier < 3; tier++) {
      const width = h * (0.5 - tier * 0.12);
      const tall = h * 0.38;
      pieces.push({
        key: `${key}:cone:${tier}`,
        kind: "cone",
        position: [x, y + trunkHeight * 0.7 + tier * h * 0.2 + tall / 2, z],
        scale: [width, tall, width],
        colour: tier === 1 ? "#3f6a45" : "#355e3d",
        sway: 0.25 + tier * 0.1,
      });
    }
    return pieces;
  }
  // A leafy crown: a few overlapping blobs around the top of the trunk.
  const blobs = birch ? 3 : 4;
  for (let i = 0; i < blobs; i++) {
    const a = r(10 + i) * Math.PI * 2;
    const spread = i === 0 ? 0 : h * (birch ? 0.12 : 0.18);
    const size = h * (birch ? 0.3 : 0.42) * (0.75 + r(20 + i) * 0.5);
    pieces.push({
      key: `${key}:crown:${i}`,
      kind: "sphere",
      position: [
        x + Math.cos(a) * spread,
        y + trunkHeight + size * (i === 0 ? 0.65 : 0.35),
        z + Math.sin(a) * spread,
      ],
      scale: [size, size * (birch ? 1.3 : 0.9), size],
      colour: i % 2 === 0 ? look.leaves : "#7fa85a",
      sway: 0.6,
    });
  }
  return pieces;
}

export function generate(stroke: StrokeView, ctx: BrushContext): PieceSpec[] {
  const p = {
    ...stroke.params,
  } as unknown as TreeLook & {
    spacing: number;
  };
  return along(stroke.points, p.spacing).flatMap(([x, z], i) => {
    const r = (salt: number) => rand(stroke.seed, i, salt);
    // A little off the line, so a row of trees looks planted, not printed.
    const tx = x + (r(3) - 0.5) * p.spacing * 0.3;
    const tz = z + (r(4) - 0.5) * p.spacing * 0.3;
    return tree(`t${i}`, tx, ctx.heightAt(tx, tz), tz, p, r);
  });
}
