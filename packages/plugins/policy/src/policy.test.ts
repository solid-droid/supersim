import type { CommandDef } from "@sq/sim-core";
import { describe, expect, it } from "vitest";
import { authorizer, type Mode, type PolicyState } from "./policy.ts";

const command = (cap: string) => ({ id: cap, cap }) as unknown as CommandDef<unknown>;
const state = (mode: Mode, extra: Partial<PolicyState> = {}): PolicyState => ({
  mode,
  roles: {},
  actors: {},
  ...extra,
});
const can = (s: PolicyState, actor: string, cap: string) => authorizer(() => s)(actor, command(cap), {}).ok;

describe("policy", () => {
  it("lets the game master do everything, in every mode", () => {
    for (const mode of ["creative", "survival", "adventure"] as const)
      expect(can(state(mode), "local", "gm.delete")).toBe(true);
  });

  it("gives players what their mode allows (the policy test matrix)", () => {
    const matrix: [Mode, string, boolean][] = [
      ["creative", "build.draw", true],
      ["creative", "gm.delete", true],
      ["survival", "build.draw", true],
      ["survival", "gm.delete", false],
      ["survival", "config.edit", false],
      ["adventure", "build.draw", false],
    ];
    for (const [mode, cap, expected] of matrix)
      expect([mode, cap, can(state(mode), "client-1", cap)]).toEqual([mode, cap, expected]);
  });

  it("uses roles given to actors, with wildcard grants, and explains a refusal", () => {
    const s = state("adventure", {
      roles: { builder: ["build.*"] },
      actors: { ana: "builder", tom: "spectator" },
    });
    expect(can(s, "ana", "build.draw")).toBe(true);
    expect(can(s, "tom", "build.draw")).toBe(false);
    const refusal = authorizer(() => s)("client-9", command("build.draw"), {});
    expect(!refusal.ok && refusal.error).toBe("Players can't build.draw in adventure mode");
  });
});
