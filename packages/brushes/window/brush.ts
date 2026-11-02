/**
 * Windows for the sockets walls and buildings leave: neighbouring windows merge into one wide window, each gets a
 * frame, glass that glows at night and a worn sill. (A filler: brush.jsonc says "fills": "window".)
 */
import type { PieceSpec, SocketSpec } from "@sim/brush-kit";

export const FRAME = "#7a5a3e";
const GLASS = "#4f6470";
export const WEAR = "#cdbfa4";
export const DOOR_WOOD = "#8a5f3d";
export const STEP = "#a59c8f";

/** Windows closer than this (m, edge to edge) on the same wall and floor become one multi-panel window. */
export const MERGE_GAP = 0.7;

/** A merged window: the sockets it covers, as one wider opening. */
export interface WindowGroup {
  readonly key: string;
  readonly position: readonly [number, number, number];
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly panels: number;
  readonly style: string;
}

/** Joins windows that sit close together on the same wall line and height (plan §3.1.1 neighbour blending). */
export function mergeWindows(sockets: readonly SocketSpec[]): WindowGroup[] {
  const lineOf = (socket: SocketSpec) => {
    // Local +x runs along the wall (local +z points out of it).
    const ux = Math.cos(socket.yaw);
    const uz = -Math.sin(socket.yaw);
    // Same wall line: same direction and same offset across it; then sort along it.
    const across = -socket.position[0] * uz + socket.position[2] * ux;
    return {
      along: socket.position[0] * ux + socket.position[2] * uz,
      key: `${socket.yaw.toFixed(2)}|${across.toFixed(1)}|${socket.position[1].toFixed(1)}`,
    };
  };
  const lines = new Map<string, { socket: SocketSpec; along: number }[]>();
  for (const socket of sockets) {
    const { along, key } = lineOf(socket);
    const list = lines.get(key) ?? [];
    list.push({ socket, along });
    lines.set(key, list);
  }
  const groups: WindowGroup[] = [];
  for (const list of lines.values()) {
    list.sort((a, b) => a.along - b.along);
    let run: typeof list = [];
    const flush = () => {
      const first = run[0];
      const last = run.at(-1);
      if (!first || !last) return;
      const from = first.along - first.socket.width / 2;
      const to = last.along + last.socket.width / 2;
      const ux = Math.cos(first.socket.yaw);
      const uz = -Math.sin(first.socket.yaw);
      const shift = (from + to) / 2 - first.along;
      groups.push({
        key: first.socket.key,
        position: [
          first.socket.position[0] + ux * shift,
          first.socket.position[1],
          first.socket.position[2] + uz * shift,
        ],
        yaw: first.socket.yaw,
        width: to - from,
        height: first.socket.height,
        panels: run.length,
        style: first.socket.style ?? "square",
      });
      run = [];
    };
    for (const item of list) {
      const previous = run.at(-1);
      if (
        previous &&
        item.along - item.socket.width / 2 - (previous.along + previous.socket.width / 2) > MERGE_GAP
      )
        flush();
      run.push(item);
    }
    flush();
  }
  return groups;
}

/** A small seeded number for a window, so its wear is the same every rebuild. */
const noise = (key: string, salt: number) => {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
};

/** A piece on a wall face: `along` across the wall, `up` from the opening's centre, `out` from the face. */
export const onFace = (group: { position: readonly [number, number, number]; yaw: number }) => {
  // Local +x runs along the wall, local +z points out of it (the socket convention).
  const ux = Math.cos(group.yaw);
  const uz = -Math.sin(group.yaw);
  const nx = Math.sin(group.yaw);
  const nz = Math.cos(group.yaw);
  return (along: number, up: number, out: number) =>
    [
      group.position[0] + ux * along + nx * out,
      group.position[1] + up,
      group.position[2] + uz * along + nz * out,
    ] as const;
};

export function fill(sockets: readonly SocketSpec[]): PieceSpec[] {
  const pieces: PieceSpec[] = [];
  for (const group of mergeWindows(sockets)) {
    const at = onFace(group);
    const { width, height, yaw, key } = group;
    const rotation = [0, yaw, 0] as const;
    pieces.push(
      {
        key: `${key}:frame`,
        kind: "box",
        position: at(0, 0, 0.02),
        rotation,
        scale: [width + 0.18, height + 0.18, 0.1],
        colour: FRAME,
      },
      {
        key: `${key}:glass`,
        kind: "box",
        position: at(0, 0, 0.05),
        rotation,
        scale: [width, height, 0.06],
        colour: GLASS,
        glow: 0.9,
      },
      {
        key: `${key}:sill`,
        kind: "box",
        position: at(0, -height / 2 - 0.12, 0.08),
        rotation,
        scale: [width + 0.3, 0.08, 0.2],
        colour: FRAME,
      },
    );
    for (let panel = 1; panel < group.panels; panel++)
      pieces.push({
        key: `${key}:mullion:${panel}`,
        kind: "box",
        position: at(-width / 2 + (width * panel) / group.panels, 0, 0.09),
        rotation,
        scale: [0.1, height, 0.06],
        colour: FRAME,
      });
    if (group.style === "arched" || group.style === "round")
      pieces.push({
        key: `${key}:arch`,
        kind: "cylinder",
        position: at(0, group.style === "round" ? 0 : height / 2, 0.04),
        rotation: [Math.PI / 2, yaw, 0],
        scale: [width + 0.18, 0.1, width + 0.18],
        colour: FRAME,
      });
    // Plaster wear: a few worn patches around the frame, different on every window but stable.
    for (let k = 0; k < 2; k++) {
      if (noise(key, k) < 0.4) continue;
      const side = noise(key, k + 10) < 0.5 ? -1 : 1;
      pieces.push({
        key: `${key}:wear:${k}`,
        kind: "box",
        position: at(
          side * (width / 2 + 0.25 + noise(key, k + 20) * 0.2),
          (noise(key, k + 30) - 0.5) * height,
          0.005,
        ),
        rotation: [0, yaw, (noise(key, k + 40) - 0.5) * 0.6],
        scale: [0.25 + noise(key, k + 50) * 0.35, 0.18 + noise(key, k + 60) * 0.25, 0.03],
        colour: WEAR,
      });
    }
  }
  return pieces;
}
