/**
 * Pieces are placed by their centre; shapes stand on their base (y = 0 is the bottom). The base is the centre
 * moved half the height down along the piece's own up axis (Euler XYZ, as three.js applies it).
 */
export function baseOf(
  centre: readonly [number, number, number],
  [rx, ry, rz]: readonly [number, number, number],
  height: number,
): [number, number, number] {
  // (0, -h/2, 0) turned by Rz, then Ry, then Rx.
  const h = -height / 2;
  const x1 = -Math.sin(rz) * h;
  const y1 = Math.cos(rz) * h;
  const x2 = Math.cos(ry) * x1;
  const z2 = -Math.sin(ry) * x1;
  const y3 = Math.cos(rx) * y1 - Math.sin(rx) * z2;
  const z3 = Math.sin(rx) * y1 + Math.cos(rx) * z2;
  return [centre[0] + x2, centre[1] + y3, centre[2] + z3];
}
