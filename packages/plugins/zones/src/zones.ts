/**
 * Zones (plan P7.8): areas drawn with the zone brush, each of a type with access rules. Pure checks: is a point
 * inside, and may this player go in (if not, a gentle reason).
 */

/** Zone types: the built-in presets of the zone brush (copies can tune their rules). */
export const ZONE_TYPES = ["public", "safe", "private", "arena", "event", "region"] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];

export interface ZoneRules {
  /** Roles let in, comma separated (empty: everyone). */
  readonly roles: string;
  readonly minLevel: number;
  /** Must be in this party ("*": any party; empty: no need). */
  readonly party: string;
  /** Highest round-trip latency let in (ms, 0: any), e.g. for a fair arena. */
  readonly maxLatency: number;
  /** Coarse regions let in, comma separated (empty: anywhere), e.g. "eu,in". */
  readonly regions: string;
  /** Said when someone can't go in (empty: a message made from the rule). */
  readonly message: string;
}

/** Who wants in. */
export interface Visitor {
  readonly role: string;
  readonly level: number;
  readonly party: string;
  readonly latency: number;
  readonly region: string;
}

const list = (text: string) =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

/** Why this visitor can't enter, or undefined when they may. Game masters may always go in. */
export function denial(rules: ZoneRules, who: Visitor, name = "this place"): string | undefined {
  if (who.role === "gm") return undefined;
  const say = (reason: string) => rules.message || reason.charAt(0).toUpperCase() + reason.slice(1);
  const roles = list(rules.roles);
  if (roles.length > 0 && !roles.includes(who.role))
    return say(`Only ${roles.join(" or ")} can go into ${name}.`);
  if (who.level < rules.minLevel)
    return say(`${name} opens at level ${rules.minLevel}. Come back a little later!`);
  if (rules.party === "*" && !who.party) return say(`Bring a party to go into ${name}.`);
  if (rules.party && rules.party !== "*" && who.party !== rules.party)
    return say(`${name} is for the ${rules.party} party.`);
  if (rules.maxLatency > 0 && who.latency > rules.maxLatency)
    return say(
      `Your connection is a bit slow for ${name} right now (it needs under ${rules.maxLatency} ms).`,
    );
  const regions = list(rules.regions);
  if (regions.length > 0 && !regions.includes(who.region))
    return say(`${name} is open to players from ${regions.join(", ")}.`);
  return undefined;
}

/** Whether a point is inside a polygon on the ground (x and z of each corner). */
export function inside(points: readonly ArrayLike<number>[], x: number, z: number): boolean {
  let within = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (!a || !b) continue;
    const [ax = 0, az = 0, bx = 0, bz = 0] = [a[0], a[2], b[0], b[2]];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) within = !within;
  }
  return within;
}
