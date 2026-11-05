import { insideOutline, type GroundOp, type GroundSample, type StrokeView } from "@sim/brush-kit";

export interface TerrainFields {
  readonly heights: Float32Array;
  readonly path: Float32Array;
  readonly water: Float32Array;
}

export function sampleTerrainField(
  values: Float32Array,
  size: number,
  segments: number,
  x: number,
  z: number,
): number {
  const count = segments + 1;
  const gx = Math.max(0, Math.min(segments, ((x + size / 2) / size) * segments));
  const gz = Math.max(0, Math.min(segments, ((z + size / 2) / size) * segments));
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const nextX = Math.min(segments, ix + 1);
  const nextZ = Math.min(segments, iz + 1);
  const fx = gx - ix;
  const fz = gz - iz;
  const top = (values[iz * count + ix] ?? 0) * (1 - fx) + (values[iz * count + nextX] ?? 0) * fx;
  const bottom = (values[nextZ * count + ix] ?? 0) * (1 - fx) + (values[nextZ * count + nextX] ?? 0) * fx;
  return top * (1 - fz) + bottom * fz;
}

export function applyStrokeToTerrain(options: TerrainFields & {
  stroke: StrokeView;
  ground: GroundOp;
  size: number;
  segments: number;
}): void {
  const { stroke, ground, heights, path, water, size, segments } = options;
  const points = stroke.points;
  if (points.length === 0) return;
  const count = segments + 1;
  const reach = ground.reach(stroke.params);
  const before = ground.before ? heights.slice() : heights;
  const cell = size / segments;
  const outline = points.map(([x, , z]) => [x, z] as const);
  const area = ground.along === "area";
  const minX = Math.min(...points.map(([x]) => x)) - reach;
  const maxX = Math.max(...points.map(([x]) => x)) + reach;
  const minZ = Math.min(...points.map(([, , z]) => z)) - reach;
  const maxZ = Math.max(...points.map(([, , z]) => z)) + reach;
  let currentX = 0;
  let currentZ = 0;
  const sample: GroundSample = {
    x: 0, z: 0, height: 0, path: 0, water: 0, distance: 0, inside: false, nearestX: 0, nearestZ: 0,
    before: (x, z) => sampleTerrainField(before, size, segments, x, z),
    average(radius) {
      let sum = 0;
      let samples = 0;
      for (let oz = -radius; oz <= radius; oz++) {
        for (let ox = -radius; ox <= radius; ox++) {
          const x = currentX + ox;
          const z = currentZ + oz;
          if (x < 0 || z < 0 || x > segments || z > segments) continue;
          sum += before[z * count + x] ?? 0;
          samples++;
        }
      }
      return samples > 0 ? sum / samples : sample.height;
    },
    falloff(distance, radius) {
      if (radius <= 0) return distance <= 0 ? 1 : 0;
      const t = Math.max(0, Math.min(1, 1 - distance / radius));
      return t * t * (3 - 2 * t);
    },
  };
  for (let iz = Math.max(0, Math.floor((minZ + size / 2) / cell)); iz <= Math.min(segments, Math.ceil((maxZ + size / 2) / cell)); iz++) {
    const z = iz * cell - size / 2;
    for (let ix = Math.max(0, Math.floor((minX + size / 2) / cell)); ix <= Math.min(segments, Math.ceil((maxX + size / 2) / cell)); ix++) {
      const x = ix * cell - size / 2;
      let distance = Infinity;
      let nearestX = points[0]![0];
      let nearestZ = points[0]![2];
      const edgeCount = area ? points.length : Math.max(1, points.length - 1);
      for (let edge = 0; edge < edgeCount; edge++) {
        const a = points[edge]!;
        const b = points[(edge + 1) % points.length]!;
        const dx = b[0] - a[0], dz = b[2] - a[2];
        const length2 = dx * dx + dz * dz;
        const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / length2));
        const nx = a[0] + t * dx, nz = a[2] + t * dz;
        const d = Math.hypot(x - nx, z - nz);
        if (d < distance) { distance = d; nearestX = nx; nearestZ = nz; }
      }
      const inside = area && insideOutline(outline, x, z);
      if (!inside && distance > reach) continue;
      const index = iz * count + ix;
      currentX = ix;
      currentZ = iz;
      sample.x = x;
      sample.z = z;
      sample.distance = distance;
      sample.inside = inside;
      sample.nearestX = nearestX;
      sample.nearestZ = nearestZ;
      sample.height = heights[index] ?? 0;
      sample.path = path[index] ?? 0;
      sample.water = water[index] ?? 0;
      ground.apply(sample, stroke.params);
      heights[index] = sample.height;
      path[index] = sample.path;
      water[index] = sample.water;
    }
  }
}
