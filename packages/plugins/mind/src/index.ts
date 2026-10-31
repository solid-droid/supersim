import { defineComponent, type PluginEntry } from "@sq/sim-core";
import { s } from "@sq/sim-schema";
import type { MindState } from "./mind.ts";

export type { Memory, MindState, Needs, Response, Traits } from "./mind.ts";
export { TOPICS } from "./mind.ts";

/** A mind on an entity or a stroke (a bridge, a house): personality, needs, memories. Saved with the world. */
export const Mind = defineComponent("Mind", s.struct({ state: s.json({}) }));

/** The "mind" service: talk to minds and tell them what happened (the assistant and scripts use it too). */
export interface MindService {
  /** Uids of everything with a mind. */
  minds(): readonly string[];
  state(uid: string): MindState | undefined;
  talk(
    uid: string,
    topic: string,
    who?: string,
  ): { readonly say: string; readonly effect?: string } | undefined;
  /** Something happened to it ("visited", "stomped on me", "brought flowers"): feeling −1..+1. */
  tell(uid: string, what: string, feeling: number, who?: string): void;
}

/** Minds (P5.7–P5.9). */
export const mindPlugin: PluginEntry = {
  manifest: { id: "mind", version: "0.1.0", runs: "both" },
  load: async () => (await import("./plugin.tsx")).mindModule,
};
