import { type Authorize, err, ok } from "@sq/sim-core";

/** Game modes (plan P8.2): what players may do, as presets over roles. */
export const MODES = ["creative", "survival", "adventure"] as const;
export type Mode = (typeof MODES)[number];

/** Capabilities a player role gets in each mode (patterns: "build.*", "*"). */
const PLAYER_CAPS: Readonly<Record<Mode, readonly string[]>> = {
  creative: ["build.*", "gm.*", "config.edit", "magic.*"],
  survival: ["build.draw"],
  adventure: [],
};

export interface PolicyState {
  readonly mode: Mode;
  /** Extra or replaced capabilities per role (role → patterns); "gm" always has everything. */
  readonly roles: Readonly<Record<string, readonly string[]>>;
  /** Which role each actor has (actor id → role); unknown actors are players, "local" is the game master. */
  readonly actors: Readonly<Record<string, string>>;
}

export const roleOf = (state: PolicyState, actor: string) =>
  state.actors[actor] ?? (actor === "local" ? "gm" : "player");

export function capsOf(state: PolicyState, role: string): readonly string[] {
  if (role === "gm") return ["*"];
  return state.roles[role] ?? (role === "player" ? PLAYER_CAPS[state.mode] : []);
}

/** Whether a pattern grants a capability ("build.*" grants "build.draw"; "*" grants everything). */
export const grants = (pattern: string, cap: string) =>
  pattern === "*" || pattern === cap || (pattern.endsWith(".*") && cap.startsWith(pattern.slice(0, -1)));

/** The authorize hook (plan P8.1): commands without a capability are open; the rest need a matching grant. */
export function authorizer(state: () => PolicyState): Authorize {
  return (actor, def) => {
    if (!def.cap) return ok(undefined);
    const current = state();
    const role = roleOf(current, actor);
    if (capsOf(current, role).some((pattern) => grants(pattern, def.cap ?? ""))) return ok(undefined);
    return err(
      `${role === "player" ? "Players" : `The ${role} role`} can't ${def.cap} in ${current.mode} mode`,
    );
  };
}
