import { s } from "@sq/sim-schema";
import type { Family, PieceSpec } from "./index.ts";
import { inGap } from "./reactions.ts";

/** Gates stand this far (m) beyond the road's edges, are this tall, and are painted a lighter wood. */
const GATE_MARGIN = 0.3;
const GATE_POST = 1.5;
const GATE_COLOUR = "#b08a62";

const LineTunables = s.struct({
  /** Distance between posts (m). */
  spacing: s.float(2, { min: 0.5, max: 8, unit: "m" }),
  colour: s.color("#8a6a4a"),
});
const POST = { width: 0.16, height: 1.2 } as const;
const RAIL = { thickness: 0.08, heights: [0.45, 0.95] } as const;

/**
 * A test fixture for the build plugin's own tests (the real fence brush is brushes/line). The "line" family: posts along a drawn line with rails between them, like a simple fence. It exercises
 * the whole pipeline (strokes, handles, rebuilds, piece diffing) before real families arrive.
 */
export const lineFamily: Family = {
  id: "line",
  label: "Fence line",
  material: "wood",
  shape: "polyline",
  tunables: LineTunables,
  presets: [
    { id: "wood", label: "Wood", values: { colour: "#8a6a4a" } },
    { id: "stone", label: "Stone", values: { colour: "#a59c8f" } },
    { id: "white", label: "White", values: { colour: "#e8e2d6" } },
  ],
  spacing: 0.5,
  reactions: [{ with: "road", make: "gate" }],
  generate(stroke, ctx) {
    const spacing = Math.max(0.5, Number(stroke.params.spacing ?? 2) || 2);
    const colour = typeof stroke.params.colour === "string" ? stroke.params.colour : "#8a6a4a";
    const pieces: PieceSpec[] = [];
    // Where a road crosses (road × fence → gate): no posts or rails in the gap, a gate across it instead.
    const gates = ctx.crossings().filter((crossing) => crossing.make === "gate");

    // Posts at every point and every `spacing` metres between them; keys count along the line, so moving the
    // end of a line only touches the posts that actually moved.
    const posts: { x: number; y: number; z: number; open: boolean }[] = [];
    const { points } = stroke;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      if (!a) continue;
      const b = points[i + 1];
      const length = b ? Math.hypot(b[0] - a[0], b[2] - a[2]) : 0;
      const between = b ? Math.max(0, Math.ceil(length / spacing) - 1) : 0;
      const before = points[i - 1];
      const previous = { length: before ? Math.hypot(a[0] - before[0], a[2] - before[2]) : 0 };
      for (let j = 0; j <= between; j++) {
        const t = between + 1 > 0 && b ? j / (between + 1) : 0;
        const x = a[0] + ((b?.[0] ?? a[0]) - a[0]) * t;
        const z = a[2] + ((b?.[2] ?? a[2]) - a[2]) * t;
        // A post standing in a gate's gap isn't built; a corner post also checks the end of the segment before.
        const open =
          inGap(gates, i, t * length - 0.01, t * length + 0.01, GATE_MARGIN) !== undefined ||
          (j === 0 &&
            inGap(gates, i - 1, previous.length - 0.01, previous.length + 0.01, GATE_MARGIN) !== undefined);
        posts.push({ x, y: ctx.heightAt(x, z), z, open });
      }
    }

    posts.forEach(({ x, y, z, open }, i) => {
      if (!open)
        pieces.push({
          key: `post:${i}`,
          kind: "box",
          position: [x, y + POST.height / 2, z],
          scale: [POST.width, POST.height, POST.width],
          colour,
        });
      const next = posts[i + 1];
      if (!next || open || next.open) return;
      const dx = next.x - x;
      const dz = next.z - z;
      const length = Math.hypot(dx, dz);
      if (length < 0.01) return;
      const yaw = -Math.atan2(dz, dx);
      const pitch = Math.atan2(next.y - y, length);
      RAIL.heights.forEach((height, r) => {
        pieces.push({
          key: `rail:${i}:${r}`,
          kind: "box",
          position: [x + dx / 2, (y + next.y) / 2 + height, z + dz / 2],
          rotation: [0, yaw, pitch],
          scale: [length, RAIL.thickness, RAIL.thickness],
          colour,
        });
      });
    });

    for (const gate of gates) {
      const a = points[gate.segment];
      const b = points[gate.segment + 1];
      if (!a || !b) continue;
      const yaw = -Math.atan2(b[2] - a[2], b[0] - a[0]);
      const ux = Math.cos(-yaw);
      const uz = Math.sin(-yaw);
      const half = gate.width / 2 + GATE_MARGIN;
      const [cx, cz] = gate.point;
      for (const side of [-1, 1]) {
        const x = cx + ux * half * side;
        const z = cz + uz * half * side;
        pieces.push({
          key: `gatepost:${gate.other}:${side}`,
          kind: "box",
          position: [x, ctx.heightAt(x, z) + GATE_POST / 2, z],
          scale: [POST.width * 1.4, GATE_POST, POST.width * 1.4],
          colour,
        });
      }
      pieces.push({
        key: `gate:${gate.other}`,
        kind: "box",
        position: [cx, ctx.heightAt(cx, cz) + 0.6, cz],
        rotation: [0, yaw, 0],
        scale: [half * 2 - POST.width * 1.4, 0.9, 0.05],
        colour: GATE_COLOUR,
      });
    }
    return pieces;
  },
};
