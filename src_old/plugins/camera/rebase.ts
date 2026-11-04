/** How far (m) the camera's focus may drift from the scene origin before the origin moves to it. */
export const REBASE_DISTANCE = 1024;
/** The origin moves in whole steps of this size (m), so ground textures and grids line up after a move. */
export const REBASE_STEP = 64;

/**
 * Where the scene origin should be for a camera focused on (x, z) in world metres: unchanged while the focus is
 * within REBASE_DISTANCE, otherwise snapped to the focus.
 */
export function rebasedOrigin(
  origin: { readonly x: number; readonly z: number },
  x: number,
  z: number,
): { readonly x: number; readonly z: number } {
  if (Math.abs(x - origin.x) <= REBASE_DISTANCE && Math.abs(z - origin.z) <= REBASE_DISTANCE) return origin;
  return { x: Math.round(x / REBASE_STEP) * REBASE_STEP, z: Math.round(z / REBASE_STEP) * REBASE_STEP };
}
