/** A door for the socket a road leaves where it meets a building (road × building): frame, planks, a step. */
import type { PieceSpec, SocketSpec } from "@sim/brush-kit";
import { DOOR_WOOD, FRAME, onFace, STEP } from "../window/brush.ts";

export function fill(sockets: readonly SocketSpec[]): PieceSpec[] {
  const pieces: PieceSpec[] = [];
  for (const socket of sockets) {
    const at = onFace(socket);
    const rotation = [0, socket.yaw, 0] as const;
    const { width, height, key } = socket;
    pieces.push(
      {
        key: `${key}:frame`,
        kind: "box",
        position: at(0, 0.05, 0.02),
        rotation,
        scale: [width + 0.24, height + 0.12, 0.1],
        colour: FRAME,
      },
      {
        key: `${key}:door`,
        kind: "box",
        position: at(0, 0, 0.06),
        rotation,
        scale: [width, height, 0.08],
        colour: DOOR_WOOD,
      },
      {
        key: `${key}:step`,
        kind: "box",
        position: at(0, -height / 2 - 0.05, 0.35),
        rotation,
        scale: [width + 0.6, 0.18, 0.6],
        colour: STEP,
      },
    );
  }
  return pieces;
}
