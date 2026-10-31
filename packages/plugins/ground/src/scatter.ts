import { createRandom } from "@sq/sim-core";

/** One grass blade: where it stands, which way it faces, how tall it is, and a shade (0..1). */
export interface Blade {
  x: number;
  z: number;
  y: number;
  yaw: number;
  height: number;
  shade: number;
}

export interface ScatterOptions {
  readonly cellSize: number;
  /** Blades per square metre on open ground. */
  readonly density: number;
  heightAt(x: number, z: number): number;
  /** 1 on roads: grass thins out and stops there. */
  pathAt(x: number, z: number): number;
}

/** Blades for one cell, the same every time for the same cell and ground (seeded by the cell). */
export function scatterCell(cx: number, cz: number, options: ScatterOptions): Blade[] {
  const random = createRandom(((cx * 73856093) ^ (cz * 19349663)) >>> 0);
  const count = Math.round(options.cellSize * options.cellSize * options.density);
  const blades: Blade[] = [];
  for (let i = 0; i < count; i++) {
    const x = (cx + random.next()) * options.cellSize;
    const z = (cz + random.next()) * options.cellSize;
    const keep = random.next();
    const yaw = random.next() * Math.PI * 2;
    const height = 0.14 + random.next() * 0.22;
    const shade = random.next();
    // Roads part the grass: fewer blades toward the middle, none on it.
    if (keep < options.pathAt(x, z) * 1.6) continue;
    blades.push({ x, z, y: options.heightAt(x, z), yaw, height, shade });
  }
  return blades;
}
