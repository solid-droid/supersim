import type { PluginEntry } from "@sq/sim-core";

export { authorizer, capsOf, grants, MODES, type Mode, type PolicyState, roleOf } from "./policy.ts";

/** The "policy" service: give the roles a logged-in player's hub account has (the first one the policy knows). */
export interface PolicyService {
  join(actor: string, roles: readonly string[]): void;
  leave(actor: string): void;
}

/** Policy (P8.1, P8.2): every command is checked against the actor's role and the game mode. */
export const policyPlugin: PluginEntry = {
  manifest: { id: "policy", version: "0.1.0", runs: "both" },
  load: async () => (await import("./plugin.tsx")).policyModule,
};
