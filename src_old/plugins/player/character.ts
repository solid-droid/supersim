/**
 * A small character controller (plan P5.2–P5.4): gravity, jumping, terrain ground, and collisions against box
 * obstacles (wall stones, building walls, fence posts) seen from above as rotated rectangles. Low boxes become
 * steps: walking into one you can step on puts you on top of it. Pure: positions in, positions out.
 */

export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
}

/** A box obstacle: its base centre, turn about y (radians), and full size. */
export interface Obstacle {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}

export interface Input {
  /** Wanted direction on the ground (unit or zero), in world axes. */
  readonly moveX: number;
  readonly moveZ: number;
  readonly jump: boolean;
  /** Flyers only: up (+1) or down (−1). */
  readonly rise: number;
}

export interface Ground {
  heightAt(x: number, z: number): number;
  /** Obstacles near a point (within `reach` m). */
  obstacles(x: number, z: number, reach: number): readonly Obstacle[];
  /** How fast time runs at a point (time fields), 1 = normal. */
  timeScaleAt?(x: number, z: number): number;
  /** A push (m/s², x and z) at a point (force fields). */
  pushAt?(x: number, z: number): readonly [number, number] | undefined;
}

export const RADIUS = 0.35;
export const TALL = 1.7;
const STEP = 0.45;
/** Earth-like gravity for a game (m/s², a little stronger than real for snappy jumps). */
export const GRAVITY = 18;
const JUMP = 6.5;
const WALK = 4.2;
const FLY = 9;

/** Pushes the body out of one obstacle (circle vs rotated rectangle), or lifts it on top if it's a step. */
/** How far a point is outside a box's footprint (0 inside), seen from above. */
function outside(box: Obstacle, x: number, z: number): number {
  const cos = Math.cos(box.yaw);
  const sin = Math.sin(box.yaw);
  const lx = (x - box.x) * cos - (z - box.z) * sin;
  const lz = (x - box.x) * sin + (z - box.z) * cos;
  return Math.hypot(Math.max(0, Math.abs(lx) - box.width / 2), Math.max(0, Math.abs(lz) - box.depth / 2));
}

function resolve(body: Body, box: Obstacle, stackTop: number): void {
  const top = box.y + box.height;
  if (body.y > top + 0.05 || body.y + TALL <= box.y) return; // clearly above or below it
  const cos = Math.cos(box.yaw);
  const sin = Math.sin(box.yaw);
  // Into the box's frame (three's Euler y: local x = (cos, -sin) in xz).
  const dx = body.x - box.x;
  const dz = body.z - box.z;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const hx = box.width / 2;
  const hz = box.depth / 2;
  const cx = Math.max(-hx, Math.min(hx, lx));
  const cz = Math.max(-hz, Math.min(hz, lz));
  const ox = lx - cx;
  const oz = lz - cz;
  const distance = Math.hypot(ox, oz);
  if (distance >= RADIUS) return;
  if (body.y >= top - 0.05) {
    // On top of it: it holds you up like ground.
    if (body.vy <= 0) {
      body.y = top;
      body.vy = 0;
      body.grounded = true;
    }
    return;
  }
  // A step only if everything stacked here is low enough (a wall of stones isn't a staircase).
  if (stackTop - body.y <= STEP && body.vy <= 0.1) {
    body.y = stackTop; // a step: stand on it
    body.vy = 0;
    body.grounded = true;
    return;
  }
  // Push out along the shortest way (from inside: the nearest face).
  let px: number;
  let pz: number;
  if (distance > 1e-6) {
    px = (ox / distance) * (RADIUS - distance);
    pz = (oz / distance) * (RADIUS - distance);
  } else {
    const toX = hx - Math.abs(lx);
    const toZ = hz - Math.abs(lz);
    px = toX < toZ ? Math.sign(lx || 1) * (toX + RADIUS) : 0;
    pz = toX < toZ ? 0 : Math.sign(lz || 1) * (toZ + RADIUS);
  }
  // Back to world axes.
  body.x += px * cos + pz * sin;
  body.z += -px * sin + pz * cos;
}

/** One step of a walker: accelerate toward the input, gravity, jump, collide, stand on the ground. */
export function stepWalker(body: Body, input: Input, dt: number, ground: Ground, gravity = GRAVITY): void {
  const ease = 1 - Math.exp(-12 * dt);
  // Field effects (plan P10.1): time runs slower here, and a force pushes outward.
  dt *= ground.timeScaleAt?.(body.x, body.z) ?? 1;
  const push = ground.pushAt?.(body.x, body.z);
  if (push) {
    body.vx += push[0] * dt;
    body.vz += push[1] * dt;
  }
  body.vx += (input.moveX * WALK - body.vx) * ease;
  body.vz += (input.moveZ * WALK - body.vz) * ease;
  if (input.jump && body.grounded) {
    body.vy = JUMP;
    body.grounded = false;
  }
  body.vy -= gravity * dt;
  body.x += body.vx * dt;
  body.z += body.vz * dt;
  body.y += body.vy * dt;
  body.grounded = false;
  const obstacles = ground.obstacles(body.x, body.z, 3);
  let stackTop = -Infinity;
  for (const box of obstacles)
    if (outside(box, body.x, body.z) < RADIUS) stackTop = Math.max(stackTop, box.y + box.height);
  for (const box of obstacles) resolve(body, box, stackTop);
  const floor = ground.heightAt(body.x, body.z);
  if (body.y <= floor) {
    body.y = floor;
    body.vy = 0;
    body.grounded = true;
  }
}

/** One step of a flyer: moves freely, rises and sinks, never below the ground. */
export function stepFlyer(body: Body, input: Input, dt: number, ground: Ground): void {
  const ease = 1 - Math.exp(-4 * dt);
  body.vx += (input.moveX * FLY - body.vx) * ease;
  body.vz += (input.moveZ * FLY - body.vz) * ease;
  body.vy += (input.rise * FLY * 0.6 - body.vy) * ease;
  body.x += body.vx * dt;
  body.z += body.vz * dt;
  body.y = Math.max(ground.heightAt(body.x, body.z) + 0.5, body.y + body.vy * dt);
}
