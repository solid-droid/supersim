/** The 12 values per stone the native generator writes (see crates/supersim/sim-native/src/wall.rs). */
export const STONE_VALUES = 12;

interface Exports {
  readonly memory: WebAssembly.Memory;
  alloc_f64(count: number): number;
  free_f64(pointer: number, count: number): void;
  wall_stones(
    points: number,
    count: number,
    seed: number,
    height: number,
    thickness: number,
    stoneLength: number,
    jitter: number,
    out: number,
    capacity: number,
  ): number;
}

export interface WallParamsLike {
  readonly height: number;
  readonly thickness: number;
  readonly stoneLength: number;
  readonly jitter: number;
}

/** Lays stones natively: one Float64Array of STONE_VALUES per stone (segment, course, index, x, z, …). */
export type NativeStones = (
  points: readonly (readonly [number, number])[],
  seed: number,
  params: WallParamsLike,
) => Float64Array;

/** Instantiates sim-native from its WASM bytes and wraps the wall generator. */
export async function loadNative(bytes: BufferSource): Promise<NativeStones> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const api = instance.exports as unknown as Exports;
  const room = { pointer: 0, capacity: 0 };
  const input = { pointer: 0, capacity: 0 };
  const ensure = (buffer: { pointer: number; capacity: number }, needed: number) => {
    if (buffer.capacity >= needed) return;
    if (buffer.pointer) api.free_f64(buffer.pointer, buffer.capacity);
    buffer.capacity = Math.max(needed, buffer.capacity * 2, 64);
    buffer.pointer = api.alloc_f64(buffer.capacity);
  };
  return (points, seed, params) => {
    ensure(input, points.length * 2);
    new Float64Array(api.memory.buffer, input.pointer, points.length * 2).set(points.flat());
    for (let attempt = 0; attempt < 2; attempt++) {
      const capacity = Math.max(256, room.capacity / STONE_VALUES);
      ensure(room, capacity * STONE_VALUES);
      const stones = api.wall_stones(
        input.pointer,
        points.length,
        seed >>> 0,
        params.height,
        params.thickness,
        params.stoneLength,
        params.jitter,
        room.pointer,
        room.capacity / STONE_VALUES,
      );
      if (stones <= room.capacity / STONE_VALUES)
        return new Float64Array(api.memory.buffer, room.pointer, stones * STONE_VALUES).slice();
      ensure(room, stones * STONE_VALUES); // not enough room: grow and lay them again
    }
    return new Float64Array(0);
  };
}
