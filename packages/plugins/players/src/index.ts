import type { PluginEntry } from "@sq/sim-core";

export { type Account, type AuditEntry, createDesk, type Desk, describeEntry } from "./desk.ts";

/** Player View (P7.7): players, their roles, grants and items, and the audit log with revert. */
export const playersPlugin: PluginEntry = {
  manifest: { id: "players", version: "0.1.0", runs: "client", gmOnly: true },
  load: async () => (await import("./plugin.tsx")).playersModule,
};
