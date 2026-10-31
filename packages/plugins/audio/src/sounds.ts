import { mutateRecipe, SOUND_PRESETS, soundPreset } from "./synth/presets.ts";
import type { SynthRecipe } from "./synth/types.ts";

/** A sound saved from the Sound Studio (in project settings: `audio.sounds`). */
export interface SavedSound {
  readonly name: string;
  readonly recipe: SynthRecipe;
}

/** What plays for an event, by default: a preset, slower for heavier things. */
const DEFAULTS: Readonly<Record<string, { preset: string; pitch: number; volume: number }>> = {
  "place:stone": { preset: "footstep-stone", pitch: 0.65, volume: 0.9 },
  "place:wood": { preset: "footstep-wood", pitch: 0.8, volume: 0.8 },
  "place:plant": { preset: "footstep-grass", pitch: 1.1, volume: 0.6 },
  "place:earth": { preset: "footstep-grass", pitch: 0.6, volume: 0.7 },
  "place:water": { preset: "footstep-water", pitch: 0.9, volume: 0.7 },
  "place:cloth": { preset: "whoosh", pitch: 1.2, volume: 0.4 },
  place: { preset: "footstep", pitch: 0.8, volume: 0.6 },
  remove: { preset: "land", pitch: 0.6, volume: 0.6 },
  // A mind's body groaning (a scared bridge, an old house).
  creak: { preset: "door-open", pitch: 0.45, volume: 0.8 },
  hit: { preset: "hit", pitch: 1, volume: 0.9 },
};

/** Event keys the studio can link sounds to (plan P4.9 sound linking rules). */
export const EVENTS = Object.keys(DEFAULTS);

export interface Resolved {
  readonly recipe: SynthRecipe;
  readonly pitch: number;
  readonly volume: number;
}

/**
 * The sound for an event: a linked studio sound if there is one (`audio.links`), else the default preset. Takes a
 * variation number so repeated placements don't sound identical.
 */
export function resolve(
  event: string,
  links: Readonly<Record<string, string>>,
  sounds: Readonly<Record<string, SavedSound>>,
  variation: number,
): Resolved | undefined {
  const material = event.includes(":") ? event : `${event}:`;
  const linked = links[event] ?? links[material.split(":")[0] ?? ""];
  const saved = linked ? sounds[linked] : undefined;
  if (saved) return { recipe: saved.recipe, pitch: 1, volume: 1 };
  const fallback = DEFAULTS[event] ?? DEFAULTS[event.split(":")[0] ?? ""];
  const preset = fallback && soundPreset(fallback.preset);
  if (!preset || !fallback) return undefined;
  return {
    recipe: mutateRecipe(preset.make(0), variation % 6, 0.08),
    pitch: fallback.pitch,
    volume: fallback.volume,
  };
}

export { SOUND_PRESETS, soundPreset };
