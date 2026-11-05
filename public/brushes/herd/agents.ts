export type Kind = "sheep" | "duck" | "bird";

export interface Agent {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rest: number;
  controlled?: boolean;
  phase: number;
}

export interface Herd {
  readonly kind: Kind;
  readonly cx: number;
  readonly cz: number;
  readonly range: number;
  readonly agents: Agent[];
}

export interface World2 {
  heightAt(x: number, z: number): number;
  waterAt(x: number, z: number): number;
  timeScaleAt?(x: number, z: number): number;
  pushAt?(x: number, z: number): readonly [number, number] | undefined;
}

const SPEED: Readonly<Record<Kind, number>> = { sheep: 0.7, duck: 0.5, bird: 6 };
const SPACING: Readonly<Record<Kind, number>> = { sheep: 1.4, duck: 0.9, bird: 2.5 };
const HEIGHT_BAND = [7, 15] as const;

export function rand(seed: number, index: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 1, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2d);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function spawnHerd(kind: Kind, cx: number, cz: number, range: number, count: number, seed: number, world: World2): Herd {
  const agents: Agent[] = [];
  for (let i = 0; i < count; i++) {
    const angle = rand(seed, i * 3) * Math.PI * 2;
    const distance = Math.sqrt(rand(seed, i * 3 + 1)) * range * 0.6;
    const x = cx + Math.cos(angle) * distance;
    const z = cz + Math.sin(angle) * distance;
    const heading = rand(seed, i * 3 + 2) * Math.PI * 2;
    const speed = SPEED[kind];
    agents.push({
      x,
      y: kind === "bird" ? world.heightAt(x, z) + 10 : world.heightAt(x, z),
      z,
      vx: Math.cos(heading) * speed,
      vy: 0,
      vz: Math.sin(heading) * speed,
      rest: kind === "sheep" ? rand(seed, i + 99) * 4 : 0,
      phase: rand(seed, i + 7) * Math.PI * 2,
    });
  }
  return { kind, cx, cz, range, agents };
}

export interface Threat {
  readonly x: number;
  readonly z: number;
  fear(agent: Agent): number;
}

export function stepHerd(herd: Herd, step: number, time: number, world: World2, threat?: Threat): void {
  const { kind, agents } = herd;
  const speed = SPEED[kind];
  const spacing = SPACING[kind];
  for (const agent of agents) {
    if (agent.controlled) continue;
    const dt = step * (world.timeScaleAt?.(agent.x, agent.z) ?? 1);
    const fear = threat ? threat.fear(agent) : 0;
    if (fear > 0.3) agent.rest = 0;
    if (agent.rest > 0) {
      agent.rest -= dt;
      continue;
    }
    let fx = 0, fy = 0, fz = 0;
    let ax = 0, az = 0, cx = 0, cz = 0, n = 0;
    for (const other of agents) {
      if (other === agent) continue;
      const dx = agent.x - other.x;
      const dz = agent.z - other.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > spacing * spacing * 16) continue;
      n++;
      ax += other.vx;
      az += other.vz;
      cx += other.x;
      cz += other.z;
      if (d2 < spacing * spacing && d2 > 1e-6) {
        fx += (dx / d2) * spacing * 2;
        fz += (dz / d2) * spacing * 2;
      }
    }
    if (n > 0 && kind === "bird") {
      fx += (ax / n - agent.vx) * 0.5 + (cx / n - agent.x) * 0.3;
      fz += (az / n - agent.vz) * 0.5 + (cz / n - agent.z) * 0.3;
    } else if (n > 0) {
      fx += (cx / n - agent.x) * 0.05;
      fz += (cz / n - agent.z) * 0.05;
    }
    const hx = herd.cx - agent.x;
    const hz = herd.cz - agent.z;
    const home = Math.hypot(hx, hz);
    if (home > herd.range * 0.7) {
      const k = ((home - herd.range * 0.7) / herd.range) * 3 * speed;
      fx += (hx / home) * k;
      fz += (hz / home) * k;
    }
    const wander = time * 0.35 + agent.phase;
    fx += Math.sin(wander) * speed * 0.6;
    fz += Math.cos(wander * 0.8) * speed * 0.6;
    if (threat && fear > 0) {
      const dx = agent.x - threat.x;
      const dz = agent.z - threat.z;
      const away = Math.hypot(dx, dz) || 1;
      fx += (dx / away) * speed * 8 * fear;
      fz += (dz / away) * speed * 8 * fear;
      agent.rest = 0;
    }
    const push = world.pushAt?.(agent.x, agent.z);
    if (push) {
      fx += push[0];
      fz += push[1];
    }
    const ahead = world.waterAt(agent.x + agent.vx, agent.z + agent.vz);
    if (kind === "sheep" && ahead > 0.5) {
      fx -= agent.vx * 4;
      fz -= agent.vz * 4;
    } else if (kind === "duck" && ahead < 0.5) {
      fx += (hx / (home || 1)) * speed * 4;
      fz += (hz / (home || 1)) * speed * 4;
    }
    if (kind === "bird") {
      const alt = agent.y - world.heightAt(agent.x, agent.z);
      if (alt < HEIGHT_BAND[0]) fy += (HEIGHT_BAND[0] - alt) * 2.5;
      else if (alt > HEIGHT_BAND[1]) fy -= (alt - HEIGHT_BAND[1]) * 1.2;
      fy += Math.sin(wander * 1.3) * 0.3;
    }
    agent.vx += fx * dt;
    agent.vy += fy * dt;
    agent.vz += fz * dt;
    const flat = Math.hypot(agent.vx, agent.vz);
    const low = speed * (kind === "bird" ? 0.6 : 0.2);
    const high = speed * (fear > 0.3 ? 4 : 1.5);
    if (flat > high || (flat < low && flat > 1e-6)) {
      const k = (flat > high ? high : low) / flat;
      agent.vx *= k;
      agent.vz *= k;
    }
    agent.vy = Math.max(-speed, Math.min(speed, agent.vy));
    agent.x += agent.vx * dt;
    agent.z += agent.vz * dt;
    if (kind === "bird") agent.y = Math.max(world.heightAt(agent.x, agent.z) + 1, agent.y + agent.vy * dt);
    else agent.y = world.heightAt(agent.x, agent.z);
    if (kind === "sheep" && rand(Math.floor(time * 2), agent.phase * 1000) < dt * 0.15)
      agent.rest = 2 + (agent.phase % 4);
  }
}
