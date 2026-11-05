import { type BrushAnimation, type BrushContext, num, type PieceSpec, type StrokeView } from "@sim/brush-kit";
import { type Kind, spawnHerd, stepHerd, type World2 } from "./agents.ts";

interface Part {
  readonly kind: "sphere" | "box";
  readonly at: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly colour: string;
  readonly wing?: boolean;
}

const PARTS: Readonly<Record<Kind, readonly Part[]>> = {
  sheep: [
    { kind: "sphere", at: [0, 0.55, 0], size: [1.1, 0.75, 0.75], colour: "#f2efe6" },
    { kind: "sphere", at: [0.6, 0.75, 0], size: [0.34, 0.34, 0.3], colour: "#3b3632" },
  ],
  duck: [
    { kind: "sphere", at: [0, 0.1, 0], size: [0.45, 0.28, 0.3], colour: "#f5f1e6" },
    { kind: "sphere", at: [0.2, 0.3, 0], size: [0.18, 0.18, 0.16], colour: "#3f7a4a" },
  ],
  bird: [
    { kind: "box", at: [0, 0, 0], size: [0.42, 0.12, 0.14], colour: "#4a4a52" },
    { kind: "box", at: [0, 0.02, 0], size: [0.22, 0.03, 0.95], colour: "#5a5a64", wing: true },
  ],
};

interface MovingPiece extends PieceSpec {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}

export function generate(_stroke: StrokeView, _ctx: BrushContext): PieceSpec[] {
  return [];
}

export function createAnimation(stroke: StrokeView, ctx: BrushContext): BrushAnimation {
  const kind = stroke.params.kind;
  if (kind !== "sheep" && kind !== "duck" && kind !== "bird") throw new Error(`Unknown animal kind: ${String(kind)}`);
  const count = Math.floor(num(stroke.params.count, 8));
  if (count < 1) throw new Error("Animal count must be positive");
  const xs = stroke.points.map(([x]) => x);
  const zs = stroke.points.map(([, , z]) => z);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const range = Math.max(4, Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2);
  const world: World2 = {
    heightAt: (x, z) => {
      const ground = ctx.heightAt(x, z);
      const level = kind === "duck" ? ctx.surfaceLevelAt("water", x, z) : undefined;
      return level === undefined ? ground : Math.max(ground, level);
    },
    waterAt: (x, z) => ctx.fieldAt("water", x, z),
  };
  const herd = spawnHerd(kind, cx, cz, range, count, stroke.seed, world);
  const pieces: MovingPiece[] = herd.agents.flatMap((_, index) => PARTS[kind].map((part, partIndex) => ({
    key: `${index}:${partIndex}`,
    kind: part.kind,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [...part.size],
    colour: part.colour,
  })));
  const updatePieces = (time: number) => {
    herd.agents.forEach((agent, index) => {
      const yaw = Math.atan2(agent.vz, agent.vx);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      PARTS[kind].forEach((part, partIndex) => {
        const piece = pieces[index * PARTS[kind].length + partIndex]!;
        piece.position[0] = agent.x + cos * part.at[0] - sin * part.at[2];
        piece.position[1] = agent.y + part.at[1];
        piece.position[2] = agent.z + sin * part.at[0] + cos * part.at[2];
        piece.rotation[1] = -yaw;
        piece.rotation[2] = kind === "bird" ? Math.max(-0.4, Math.min(0.4, agent.vy * 0.2)) : 0;
        if (part.wing) piece.scale[0] = part.size[0] * (0.6 + 0.4 * Math.sin(time * 14 + agent.phase));
      });
    });
  };
  updatePieces(0);
  return {
    pieces,
    update(deltaSeconds, elapsedSeconds) {
      stepHerd(herd, deltaSeconds, elapsedSeconds, world);
      updatePieces(elapsedSeconds);
    },
  };
}
