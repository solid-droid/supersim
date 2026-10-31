/**
 * Combat rules (plan P6.2, P6.3): health with i-frames (a hit can't land twice in a blink), teams (no friendly
 * fire), a melee cone, and a pool of projectiles kept in typed arrays (no allocation while they fly).
 */

/** After a hit, a target can't be hit again for this long (s). */
export const I_FRAMES = 0.4;

export interface Target {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Rough size (m): how close a hit has to come. */
  readonly radius: number;
  readonly team: string;
}

/** Health bookkeeping for hits; returns what a hit did (nothing during i-frames or against the same team). */
export function hit(
  health: { hp: number; lastHit: number },
  amount: number,
  now: number,
  sameTeam: boolean,
): { readonly dealt: number; readonly died: boolean } {
  if (sameTeam || health.hp <= 0 || now - health.lastHit < I_FRAMES) return { dealt: 0, died: false };
  const dealt = Math.min(health.hp, amount);
  health.hp -= dealt;
  health.lastHit = now;
  return { dealt, died: health.hp <= 0 };
}

/** Targets a melee swing reaches: within `reach`, in front (a 120° cone), not on the attacker's team. */
export function swing(
  from: { readonly x: number; readonly z: number; readonly facing: number; readonly team: string },
  targets: readonly Target[],
  reach = 1.8,
): Target[] {
  const fx = Math.cos(from.facing);
  const fz = Math.sin(from.facing);
  return targets.filter((target) => {
    if (target.team === from.team) return false;
    const dx = target.x - from.x;
    const dz = target.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance > reach + target.radius) return false;
    return distance < 0.3 || (dx * fx + dz * fz) / distance > 0.5;
  });
}

const MAX = 256;
const GRAVITY = 9.8;

/** Pooled projectiles: positions, velocities, lifetimes and owners in typed arrays. */
export function createProjectiles() {
  const position = new Float32Array(MAX * 3);
  const velocity = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX);
  const team = new Array<string>(MAX).fill("");
  const state = { next: 0 };

  return {
    position,
    life,
    MAX,
    /** Throws one (reuses the oldest slot when all are in flight). */
    fire(
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      owner: string,
      seconds = 3,
    ): void {
      const i = state.next;
      state.next = (state.next + 1) % MAX;
      position.set([x, y, z], i * 3);
      velocity.set([vx, vy, vz], i * 3);
      life[i] = seconds;
      team[i] = owner;
    },
    /** Moves every live projectile; calls `onHit` for the first target each one touches (then it's spent). */
    step(dt: number, targets: readonly Target[], onHit: (target: Target, slot: number) => void): void {
      for (let i = 0; i < MAX; i++) {
        if ((life[i] ?? 0) <= 0) continue;
        life[i] = (life[i] ?? 0) - dt;
        const p = i * 3;
        velocity[p + 1] = (velocity[p + 1] ?? 0) - GRAVITY * dt * 0.3;
        position[p] = (position[p] ?? 0) + (velocity[p] ?? 0) * dt;
        position[p + 1] = (position[p + 1] ?? 0) + (velocity[p + 1] ?? 0) * dt;
        position[p + 2] = (position[p + 2] ?? 0) + (velocity[p + 2] ?? 0) * dt;
        for (const target of targets) {
          if (target.team === team[i]) continue;
          const dx = (position[p] ?? 0) - target.x;
          const dy = (position[p + 1] ?? 0) - target.y;
          const dz = (position[p + 2] ?? 0) - target.z;
          if (dx * dx + dy * dy + dz * dz > (target.radius + 0.15) ** 2) continue;
          life[i] = 0;
          onHit(target, i);
          break;
        }
      }
    },
  };
}
