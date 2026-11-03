/**
 * Sound presets / generators — zero-budget content: every built-in sound is a synth recipe. `make(seed)` gives a
 * variation (seed 0 = the canonical reference); the Sound workspace's "Generate" buttons call it with a random seed.
 * Music loops share one length (8 s = 4 bars at 120 BPM) so adaptive layers stay in sync.
 */

import { mulberry32 } from "./synth.ts";
import type { SoundBus, SynthLayer, SynthRecipe } from "./types.ts";

export type SoundCategory =
  | "combat"
  | "movement"
  | "footsteps"
  | "pickup"
  | "ui"
  | "world"
  | "ambience"
  | "music"
  | "stinger";

export interface SoundPreset {
  id: string;
  name: string;
  category: SoundCategory;
  description: string;
  bus: SoundBus;
  loop?: boolean;
  /** Playback defaults for the asset. */
  play?: {
    volume?: number;
    pitchVar?: number;
    volumeVar?: number;
    maxVoices?: number;
    priority?: number;
    cooldown?: number;
    spatial?: boolean;
    refDistance?: number;
    maxDistance?: number;
  };
  make(seed?: number): SynthRecipe;
}

export const MUSIC_LOOP_SECONDS = 8;
const STEP = 0.125; // 16th notes at 120 BPM
const STEPS = Math.round(MUSIC_LOOP_SECONDS / STEP);

let lid = 0;
const L = (over: Partial<SynthLayer>): SynthLayer => ({
  id: `l${++lid}`,
  wave: "square",
  attack: 0,
  sustain: 0.05,
  decay: 0.15,
  freq: 440,
  gain: 0.5,
  ...over,
});

/** Jitter helper: v × (1 ± amt) with the generator. */
function jit(r: () => number) {
  return (v: number, amt = 0.15) => v * (1 + (r() * 2 - 1) * amt);
}

function recipe(layers: SynthLayer[], extra: Omit<SynthRecipe, "layers"> = {}, seed = 0): SynthRecipe {
  // stable ids per recipe (l1, l2, …) so equal recipes compare equal
  return { layers: layers.map((l, i) => ({ ...l, id: `l${i + 1}` })), seed: seed + 1, ...extra };
}

/** A sparse note sequence over the music loop: `hits` = [step, semitones] pairs. */
function seq(hits: [number, number][], steps = STEPS): (number | null)[] {
  const s: (number | null)[] = new Array(steps).fill(null);
  for (const [k, v] of hits) if (k >= 0 && k < steps) s[k] = v;
  return s;
}

// ------------------------------------------------------------------ footsteps

function footstep(
  kind: "dirt" | "grass" | "stone" | "wood" | "water" | "sand" | "snow",
): (seed?: number) => SynthRecipe {
  return (seed = 0) => {
    const j = jit(mulberry32(seed * 977 + 13));
    const k = seed ? j : (v: number) => v;
    switch (kind) {
      case "grass":
        return recipe(
          [
            L({
              wave: "white",
              attack: 0.004,
              sustain: 0.02,
              decay: k(0.11),
              highpass: 1400,
              lowpass: k(6500),
              crackle: 260,
              gain: 0.32,
            }),
            L({ wave: "brown", attack: 0.002, sustain: 0.01, decay: 0.07, lowpass: 500, gain: 0.35 }),
          ],
          {},
          seed,
        );
      case "stone":
        return recipe(
          [
            L({
              wave: "white",
              sustain: 0.004,
              decay: k(0.05),
              highpass: 700,
              lowpass: k(4200),
              resonance: 0.5,
              gain: 0.45,
            }),
            L({ wave: "triangle", freq: k(230), slide: -1.2, sustain: 0.005, decay: 0.045, gain: 0.3 }),
          ],
          {},
          seed,
        );
      case "wood":
        return recipe(
          [
            L({
              wave: "triangle",
              freq: k(135),
              slide: -1.3,
              sustain: 0.01,
              decay: k(0.12),
              punch: 0.4,
              gain: 0.7,
            }),
            L({ wave: "white", sustain: 0.005, decay: 0.05, lowpass: 2200, gain: 0.22 }),
          ],
          {},
          seed,
        );
      case "water":
        return recipe(
          [
            L({
              wave: "white",
              attack: 0.01,
              sustain: 0.03,
              decay: k(0.2),
              lowpass: k(700),
              lowpassSweep: 3,
              resonance: 0.55,
              gain: 0.45,
            }),
            L({ wave: "sine", freq: k(520), slide: 2.2, sustain: 0.01, decay: 0.08, gain: 0.12 }),
          ],
          {},
          seed,
        );
      case "sand":
        return recipe(
          [
            L({
              wave: "white",
              attack: 0.006,
              sustain: 0.02,
              decay: k(0.1),
              lowpass: 2600,
              highpass: 300,
              crackle: 600,
              gain: 0.3,
            }),
          ],
          {},
          seed,
        );
      case "snow":
        return recipe(
          [
            L({
              wave: "white",
              attack: 0.01,
              sustain: 0.03,
              decay: k(0.13),
              lowpass: 3200,
              highpass: 600,
              crackle: 1300,
              gain: 0.32,
            }),
            L({ wave: "brown", sustain: 0.02, decay: 0.08, lowpass: 400, gain: 0.25 }),
          ],
          {},
          seed,
        );
      default:
        return recipe(
          [
            L({
              wave: "white",
              attack: 0.002,
              sustain: 0.01,
              decay: k(0.08),
              lowpass: k(1500),
              resonance: 0.2,
              gain: 0.5,
            }),
            L({ wave: "sine", freq: k(95), slide: -1, sustain: 0.01, decay: 0.06, gain: 0.4 }),
          ],
          {},
          seed,
        );
    }
  };
}

// ------------------------------------------------------------------ music

const A3 = 220;
/** Am – F – C – G, one chord per bar (16 steps). */
const CHORDS = [
  [0, 3, 7],
  [-4, 0, 3],
  [3, 7, 10],
  [-2, 2, 5],
];

function padLayer(voice: number, seed: number): SynthLayer {
  const r = mulberry32(seed * 31 + voice);
  return L({
    wave: voice === 0 ? "triangle" : "sine",
    freq: A3 * (voice === 0 ? 1 : 1.0),
    attack: 0.6,
    sustain: 1.1,
    decay: 0.3,
    gain: voice === 0 ? 0.28 : 0.2,
    vibratoDepth: 0.06,
    vibratoSpeed: 4 + r(),
    notes: { seq: seq(CHORDS.map((c, b) => [b * 16, c[voice]] as [number, number])), step: STEP },
  });
}

const PENTA = [0, 3, 5, 7, 10, 12, 15];

// ------------------------------------------------------------------ the list

export const SOUND_PRESETS: SoundPreset[] = [
  // combat
  {
    id: "hit",
    name: "Hit",
    category: "combat",
    description: "Punchy impact: noise crack + low thump",
    bus: "sfx",
    play: { pitchVar: 1.5, volumeVar: 0.15, maxVoices: 6, priority: 7 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({ wave: "white", sustain: 0.02, decay: j(0.15), lowpass: j(3200), lowpassSweep: -3, gain: 0.6 }),
          L({
            wave: "sine",
            freq: j(160),
            slide: -2.5,
            sustain: 0.02,
            decay: j(0.18),
            punch: 0.6,
            gain: 0.8,
          }),
        ],
        { fx: { distortion: 0.2 } },
        s,
      );
    },
  },
  {
    id: "slash",
    name: "Slash",
    category: "combat",
    description: "Sword whoosh: a band of noise sweeping up",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.1, maxVoices: 4, priority: 6 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "white",
            attack: j(0.03),
            sustain: 0.05,
            decay: j(0.18),
            lowpass: j(900),
            lowpassSweep: 2.4,
            resonance: 0.6,
            highpass: 350,
            gain: 0.75,
          }),
          L({
            wave: "saw",
            freq: j(300),
            slide: -1.5,
            attack: 0.02,
            sustain: 0.04,
            decay: 0.12,
            lowpass: 1500,
            gain: 0.08,
          }),
        ],
        {},
        s,
      );
    },
  },
  {
    id: "explosion",
    name: "Explosion",
    category: "combat",
    description: "Boom with a long rumbling tail",
    bus: "sfx",
    play: { pitchVar: 1, volumeVar: 0.1, maxVoices: 3, priority: 9, maxDistance: 80, refDistance: 6 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({ wave: "brown", sustain: 0.15, decay: j(1.3), lowpass: j(2600), lowpassSweep: -1.6, gain: 1 }),
          L({ wave: "noise", freq: j(70), slide: -0.6, sustain: 0.05, decay: j(0.8), gain: 0.5 }),
          L({ wave: "sine", freq: 70, slide: -1, sustain: 0.05, decay: 0.5, punch: 0.8, gain: 0.7 }),
        ],
        { fx: { distortion: 0.35, reverb: { size: 0.6, mix: 0.25 } } },
        s,
      );
    },
  },
  {
    id: "laser",
    name: "Laser",
    category: "combat",
    description: "Pew: a fast falling saw zap",
    bus: "sfx",
    play: { pitchVar: 1.5, volumeVar: 0.1, maxVoices: 6, priority: 4 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "saw",
            freq: j(1400),
            slide: j(-3.2),
            sustain: 0.04,
            decay: j(0.14),
            lowpass: 6000,
            gain: 0.32,
          }),
          L({ wave: "square", freq: j(700), slide: -3, duty: 0.3, sustain: 0.03, decay: 0.12, gain: 0.14 }),
        ],
        {},
        s,
      );
    },
  },
  {
    id: "bullet",
    name: "Bullet",
    category: "combat",
    description: "Short gunshot crack (bullet-hell friendly: tiny, voice-limited)",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.2, maxVoices: 5, priority: 3, cooldown: 0.04 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({ wave: "white", sustain: 0.01, decay: j(0.12), lowpass: 5000, lowpassSweep: -4, gain: 0.7 }),
          L({ wave: "sine", freq: j(180), slide: -3, sustain: 0.005, decay: 0.08, gain: 0.5 }),
        ],
        { fx: { distortion: 0.3 } },
        s,
      );
    },
  },
  {
    id: "hurt",
    name: "Hurt",
    category: "combat",
    description: "Ouch: a wobbling falling square",
    bus: "sfx",
    play: { pitchVar: 1, maxVoices: 2, priority: 8 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "square",
            freq: j(420),
            slide: -2,
            vibratoDepth: 2,
            vibratoSpeed: 28,
            sustain: 0.05,
            decay: j(0.2),
            duty: 0.4,
            lowpass: 3500,
            gain: 0.3,
          }),
        ],
        {},
        s,
      );
    },
  },
  // movement
  {
    id: "jump",
    name: "Jump",
    category: "movement",
    description: "Boing: a rising square blip",
    bus: "sfx",
    play: { pitchVar: 1, maxVoices: 2, priority: 6 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "square",
            freq: j(260),
            slide: j(1.8),
            sustain: 0.05,
            decay: j(0.15),
            dutySweep: -0.6,
            lowpass: 4000,
            gain: 0.3,
          }),
        ],
        {},
        s,
      );
    },
  },
  {
    id: "land",
    name: "Land",
    category: "movement",
    description: "Thud of a landing",
    bus: "sfx",
    play: { pitchVar: 1.5, volumeVar: 0.15, maxVoices: 3, priority: 6 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "sine",
            freq: j(110),
            slide: -1.5,
            sustain: 0.01,
            decay: j(0.15),
            punch: 0.5,
            gain: 0.8,
          }),
          L({ wave: "white", sustain: 0.01, decay: 0.1, lowpass: 1200, gain: 0.35 }),
        ],
        {},
        s,
      );
    },
  },
  {
    id: "whoosh",
    name: "Whoosh",
    category: "movement",
    description: "Dash / glide air rush",
    bus: "sfx",
    play: { pitchVar: 2, maxVoices: 3, priority: 4 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "pink",
            attack: j(0.12),
            sustain: 0.1,
            decay: j(0.3),
            lowpass: 500,
            lowpassSweep: 1.5,
            resonance: 0.4,
            gain: 0.8,
          }),
        ],
        {},
        s,
      );
    },
  },
  // footsteps (resolved by surface: footstep-<surface>, else footstep)
  {
    id: "footstep",
    name: "Footstep",
    category: "footsteps",
    description: "Default step (dirt / unknown surface)",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.25, maxVoices: 6, priority: 2, cooldown: 0.05, maxDistance: 25 },
    make: footstep("dirt"),
  },
  {
    id: "footstep-grass",
    name: "Footstep grass",
    category: "footsteps",
    description: "Soft rustling step",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.25, maxVoices: 6, priority: 2, cooldown: 0.05, maxDistance: 25 },
    make: footstep("grass"),
  },
  {
    id: "footstep-stone",
    name: "Footstep stone",
    category: "footsteps",
    description: "Hard click on rock",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.25, maxVoices: 6, priority: 2, cooldown: 0.05, maxDistance: 25 },
    make: footstep("stone"),
  },
  {
    id: "footstep-wood",
    name: "Footstep wood",
    category: "footsteps",
    description: "Hollow knock on planks",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.25, maxVoices: 6, priority: 2, cooldown: 0.05, maxDistance: 25 },
    make: footstep("wood"),
  },
  {
    id: "footstep-water",
    name: "Footstep water",
    category: "footsteps",
    description: "Splashy wade",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.25, maxVoices: 6, priority: 2, cooldown: 0.05, maxDistance: 25 },
    make: footstep("water"),
  },
  {
    id: "footstep-sand",
    name: "Footstep sand",
    category: "footsteps",
    description: "Grainy shuffle",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.25, maxVoices: 6, priority: 2, cooldown: 0.05, maxDistance: 25 },
    make: footstep("sand"),
  },
  {
    id: "footstep-snow",
    name: "Footstep snow",
    category: "footsteps",
    description: "Crunchy snow",
    bus: "sfx",
    play: { pitchVar: 2, volumeVar: 0.25, maxVoices: 6, priority: 2, cooldown: 0.05, maxDistance: 25 },
    make: footstep("snow"),
  },
  // pickups / world
  {
    id: "pickup",
    name: "Pickup",
    category: "pickup",
    description: "Coin: a bright two-note blip",
    bus: "sfx",
    play: { pitchVar: 0.5, maxVoices: 3, priority: 7, spatial: false },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "square",
            freq: j(988, 0.2),
            sustain: 0.06,
            decay: j(0.28),
            punch: 0.35,
            arpeggio: { at: 0.07, semitones: 5 },
            duty: 0.45,
            lowpass: 7000,
            gain: 0.28,
          }),
        ],
        {},
        s,
      );
    },
  },
  {
    id: "powerup",
    name: "Power-up",
    category: "pickup",
    description: "Rising arpeggio with vibrato",
    bus: "sfx",
    play: { maxVoices: 2, priority: 7, spatial: false },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "square",
            freq: j(330),
            slide: 1.2,
            repeat: 0.09,
            vibratoDepth: 0.3,
            vibratoSpeed: 12,
            sustain: 0.35,
            decay: 0.3,
            lowpass: 5000,
            gain: 0.22,
          }),
        ],
        { fx: { delay: { time: 0.09, feedback: 0.3, mix: 0.25 } } },
        s,
      );
    },
  },
  {
    id: "door-open",
    name: "Door open",
    category: "world",
    description: "Creaky hinge and a soft knock",
    bus: "sfx",
    play: { pitchVar: 1, maxVoices: 2, priority: 6 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "saw",
            freq: j(75),
            slide: 0.4,
            vibratoDepth: 1.5,
            vibratoSpeed: j(9),
            attack: 0.05,
            sustain: 0.45,
            decay: 0.3,
            lowpass: 900,
            resonance: 0.45,
            gain: 0.32,
          }),
          L({
            wave: "triangle",
            freq: 95,
            slide: -1.2,
            sustain: 0.01,
            decay: 0.18,
            punch: 0.4,
            delay: 0.75,
            gain: 0.6,
          }),
        ],
        { fx: { reverb: { size: 0.3, mix: 0.15 } } },
        s,
      );
    },
  },
  {
    id: "door-close",
    name: "Door close",
    category: "world",
    description: "Wooden thump",
    bus: "sfx",
    play: { pitchVar: 1, maxVoices: 2, priority: 6 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "triangle",
            freq: j(85),
            slide: -1.4,
            sustain: 0.02,
            decay: j(0.25),
            punch: 0.6,
            gain: 0.8,
          }),
          L({ wave: "white", sustain: 0.01, decay: 0.08, lowpass: 1600, gain: 0.3 }),
        ],
        { fx: { reverb: { size: 0.35, mix: 0.2 } } },
        s,
      );
    },
  },
  {
    id: "switch",
    name: "Switch",
    category: "world",
    description: "Mechanical click-clack (plates, levers)",
    bus: "sfx",
    play: { pitchVar: 1, maxVoices: 2, priority: 5 },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({ wave: "white", sustain: 0.003, decay: 0.03, highpass: 1500, gain: 0.5 }),
          L({
            wave: "square",
            freq: j(600),
            sustain: 0.005,
            decay: 0.03,
            delay: 0.07,
            lowpass: 3000,
            gain: 0.25,
          }),
        ],
        {},
        s,
      );
    },
  },
  // UI
  {
    id: "ui-click",
    name: "UI click",
    category: "ui",
    description: "Tiny menu tick",
    bus: "ui",
    play: { maxVoices: 2, spatial: false },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [L({ wave: "square", freq: j(1400), sustain: 0.005, decay: 0.03, lowpass: 5000, gain: 0.22 })],
        {},
        s,
      );
    },
  },
  {
    id: "ui-confirm",
    name: "UI confirm",
    category: "ui",
    description: "Positive two-tone",
    bus: "ui",
    play: { maxVoices: 2, spatial: false },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [
          L({
            wave: "square",
            freq: j(880),
            sustain: 0.04,
            decay: 0.12,
            arpeggio: { at: 0.05, semitones: 7 },
            lowpass: 5000,
            gain: 0.2,
          }),
        ],
        {},
        s,
      );
    },
  },
  {
    id: "ui-back",
    name: "UI back",
    category: "ui",
    description: "Soft falling tone",
    bus: "ui",
    play: { maxVoices: 2, spatial: false },
    make: (s = 0) => {
      const j = s ? jit(mulberry32(s)) : (v: number) => v;
      return recipe(
        [L({ wave: "triangle", freq: j(660), slide: -1.5, sustain: 0.03, decay: 0.1, gain: 0.3 })],
        {},
        s,
      );
    },
  },
  // ambience loops
  {
    id: "amb-wind",
    name: "Wind",
    category: "ambience",
    description: "Gusty wind bed (loop) — drive it with env wind",
    bus: "ambience",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) =>
      recipe(
        [
          L({
            wave: "brown",
            sustain: 8,
            decay: 0,
            lowpass: 480,
            resonance: 0.35,
            filterLfo: { depth: 1.1, speed: 0.125 },
            tremolo: { depth: 0.55, speed: 0.25 },
            gain: 0.8,
          }),
          L({
            wave: "pink",
            sustain: 8,
            decay: 0,
            highpass: 1800,
            lowpass: 3800,
            resonance: 0.5,
            filterLfo: { depth: 0.5, speed: 0.375 },
            tremolo: { depth: 0.85, speed: 0.375 },
            gain: 0.12,
          }),
        ],
        { length: 8 },
        s,
      ),
  },
  {
    id: "amb-birds",
    name: "Birdsong",
    category: "ambience",
    description: "Chirping birds (loop) — daytime",
    bus: "ambience",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) => {
      const r = mulberry32(s * 7 + 101);
      const steps = 64;
      const a: [number, number][] = [],
        b: [number, number][] = [];
      for (let k = 0; k < steps; k++) {
        if (r() < 0.16) a.push([k, Math.floor(r() * 7) - 2]);
        if (r() < 0.08) b.push([k, Math.floor(r() * 5)]);
      }
      return recipe(
        [
          L({
            wave: "sine",
            freq: 2600,
            slide: 3.5,
            vibratoDepth: 2.5,
            vibratoSpeed: 38,
            attack: 0.005,
            sustain: 0.03,
            decay: 0.05,
            gain: 0.18,
            notes: { seq: seq(a, steps), step: 0.125 },
          }),
          L({
            wave: "sine",
            freq: 1800,
            slide: -2.5,
            vibratoDepth: 1,
            vibratoSpeed: 22,
            attack: 0.01,
            sustain: 0.05,
            decay: 0.08,
            gain: 0.14,
            notes: { seq: seq(b, steps), step: 0.125 },
          }),
          L({ wave: "pink", sustain: 8, decay: 0, lowpass: 900, highpass: 120, gain: 0.04 }),
        ],
        { length: 8, fx: { reverb: { size: 0.55, mix: 0.3 } } },
        s,
      );
    },
  },
  {
    id: "amb-rain",
    name: "Rain",
    category: "ambience",
    description: "Steady rain with drops (loop) — weather rain / storm",
    bus: "ambience",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) =>
      recipe(
        [
          L({
            wave: "white",
            sustain: 8,
            decay: 0,
            highpass: 900,
            lowpass: 7000,
            tremolo: { depth: 0.15, speed: 0.5 },
            gain: 0.3,
          }),
          L({ wave: "pink", sustain: 8, decay: 0, lowpass: 1300, gain: 0.3 }),
          L({ wave: "none", sustain: 8, decay: 0, crackle: 45, highpass: 2500, lowpass: 9000, gain: 0.35 }),
        ],
        { length: 8 },
        s,
      ),
  },
  {
    id: "amb-fire",
    name: "Fire",
    category: "ambience",
    description: "Crackling campfire (loop) — put it on a fire entity",
    bus: "ambience",
    loop: true,
    play: { spatial: true, maxVoices: 4, refDistance: 1.5, maxDistance: 18 },
    make: (s = 0) =>
      recipe(
        [
          L({
            wave: "brown",
            sustain: 8,
            decay: 0,
            lowpass: 380,
            tremolo: { depth: 0.35, speed: 0.5 },
            gain: 0.6,
          }),
          L({ wave: "none", sustain: 8, decay: 0, crackle: 16, highpass: 1400, gain: 0.55 }),
          L({
            wave: "white",
            sustain: 8,
            decay: 0,
            highpass: 2500,
            lowpass: 5000,
            tremolo: { depth: 0.7, speed: 1.25 },
            gain: 0.03,
          }),
        ],
        { length: 8 },
        s,
      ),
  },
  {
    id: "amb-water",
    name: "River",
    category: "ambience",
    description: "Flowing water (loop) — near water",
    bus: "ambience",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) =>
      recipe(
        [
          L({
            wave: "pink",
            sustain: 8,
            decay: 0,
            lowpass: 1300,
            highpass: 180,
            resonance: 0.3,
            filterLfo: { depth: 0.6, speed: 0.25 },
            gain: 0.55,
          }),
          L({
            wave: "white",
            sustain: 8,
            decay: 0,
            highpass: 3000,
            lowpass: 6500,
            tremolo: { depth: 0.6, speed: 0.5 },
            gain: 0.07,
          }),
          L({ wave: "none", sustain: 8, decay: 0, crackle: 8, lowpass: 1500, highpass: 400, gain: 0.25 }),
        ],
        { length: 8 },
        s,
      ),
  },
  {
    id: "amb-night",
    name: "Night crickets",
    category: "ambience",
    description: "Crickets (loop) — night time",
    bus: "ambience",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) => {
      const r = mulberry32(s * 5 + 77);
      const steps = 160;
      const hits: [number, number][] = [];
      for (let k = 0; k < steps; k += 4) if (r() < 0.55) for (let q = 0; q < 3; q++) hits.push([k + q, 0]);
      return recipe(
        [
          L({
            wave: "square",
            freq: 4300,
            duty: 0.3,
            attack: 0.002,
            sustain: 0.015,
            decay: 0.02,
            lowpass: 6000,
            gain: 0.06,
            notes: { seq: seq(hits, steps), step: 0.05 },
          }),
          L({ wave: "pink", sustain: 8, decay: 0, lowpass: 600, gain: 0.05 }),
        ],
        { length: 8, fx: { reverb: { size: 0.5, mix: 0.25 } } },
        s,
      );
    },
  },
  // music (adaptive layers: same 8 s loop length → they stay in sync)
  {
    id: "music-pad",
    name: "Music: calm pad",
    category: "music",
    description: "Am–F–C–G chord pad (layer 1, always on)",
    bus: "music",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) =>
      recipe(
        [padLayer(0, s), padLayer(1, s), padLayer(2, s)],
        { length: MUSIC_LOOP_SECONDS, fx: { lowpass: 2600, reverb: { size: 0.7, mix: 0.4 } } },
        s,
      ),
  },
  {
    id: "music-bass",
    name: "Music: bass pulse",
    category: "music",
    description: "Root notes on the beat (layer 2, mid intensity)",
    bus: "music",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) => {
      const hits: [number, number][] = [];
      for (let b = 0; b < 4; b++)
        for (let q = 0; q < 16; q += 4) hits.push([b * 16 + q, (CHORDS[b]?.[0] ?? 0) - (q === 8 ? 0 : 12)]);
      return recipe(
        [
          L({
            wave: "triangle",
            freq: A3 / 2,
            attack: 0.005,
            sustain: 0.12,
            decay: 0.25,
            punch: 0.3,
            lowpass: 900,
            gain: 0.5,
            notes: { seq: seq(hits), step: STEP },
          }),
        ],
        { length: MUSIC_LOOP_SECONDS },
        s,
      );
    },
  },
  {
    id: "music-drums",
    name: "Music: drums",
    category: "music",
    description: "Kick, snare and hats (layer 3, high intensity)",
    bus: "music",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) => {
      const kick: [number, number][] = [],
        snare: [number, number][] = [],
        hat: [number, number][] = [];
      for (let k = 0; k < STEPS; k++) {
        const q = k % 16;
        if (q === 0 || q === 8 || q === 10) kick.push([k, 0]);
        if (q === 4 || q === 12) snare.push([k, 0]);
        if (k % 2 === 1) hat.push([k, 0]);
      }
      return recipe(
        [
          L({
            wave: "sine",
            freq: 150,
            slide: -4,
            sustain: 0.01,
            decay: 0.16,
            punch: 0.6,
            gain: 0.8,
            notes: { seq: seq(kick), step: STEP },
          }),
          L({
            wave: "white",
            sustain: 0.01,
            decay: 0.12,
            lowpass: 4500,
            highpass: 700,
            gain: 0.35,
            notes: { seq: seq(snare), step: STEP },
          }),
          L({
            wave: "triangle",
            freq: 210,
            slide: -1,
            sustain: 0.01,
            decay: 0.07,
            gain: 0.25,
            notes: { seq: seq(snare), step: STEP },
          }),
          L({
            wave: "white",
            sustain: 0.002,
            decay: 0.03,
            highpass: 7000,
            gain: 0.16,
            notes: { seq: seq(hat), step: STEP },
          }),
        ],
        { length: MUSIC_LOOP_SECONDS },
        s,
      );
    },
  },
  {
    id: "music-lead",
    name: "Music: lead",
    category: "music",
    description: "Pentatonic arpeggio lead (layer 4, top intensity)",
    bus: "music",
    loop: true,
    play: { spatial: false, maxVoices: 1 },
    make: (s = 0) => {
      const r = mulberry32(s * 13 + 5);
      const hits: [number, number][] = [];
      for (let k = 0; k < STEPS; k += 2)
        if (r() < 0.6)
          hits.push([
            k,
            12 + (CHORDS[Math.floor(k / 16)]?.[0] ?? 0) + (PENTA[Math.floor(r() * PENTA.length)] ?? 0),
          ]);
      return recipe(
        [
          L({
            wave: "square",
            freq: A3,
            duty: 0.25,
            attack: 0.005,
            sustain: 0.08,
            decay: 0.12,
            lowpass: 3000,
            gain: 0.16,
            notes: { seq: seq(hits), step: STEP },
          }),
        ],
        { length: MUSIC_LOOP_SECONDS, fx: { delay: { time: 0.375, feedback: 0.35, mix: 0.3 } } },
        s,
      );
    },
  },
  // stingers
  {
    id: "stinger-discover",
    name: "Stinger: discover",
    category: "stinger",
    description: "Bright rising arpeggio (waystone lit, area found)",
    bus: "music",
    play: { spatial: false, maxVoices: 1, priority: 9 },
    make: (s = 0) =>
      recipe(
        [
          L({
            wave: "triangle",
            freq: A3 * 2,
            attack: 0.01,
            sustain: 0.25,
            decay: 0.6,
            gain: 0.35,
            notes: { seq: [0, 3, 7, 12, 15, 19], step: 0.11 },
          }),
          L({ wave: "sine", freq: A3, attack: 0.3, sustain: 0.8, decay: 0.8, gain: 0.2 }),
        ],
        { fx: { reverb: { size: 0.75, mix: 0.45 } } },
        s,
      ),
  },
  {
    id: "stinger-danger",
    name: "Stinger: danger",
    category: "stinger",
    description: "Low ominous hit (boss, ambush)",
    bus: "music",
    play: { spatial: false, maxVoices: 1, priority: 9 },
    make: (s = 0) =>
      recipe(
        [
          L({
            wave: "saw",
            freq: 55,
            attack: 0.01,
            sustain: 0.4,
            decay: 1,
            lowpass: 700,
            resonance: 0.5,
            gain: 0.5,
            vibratoDepth: 0.3,
            vibratoSpeed: 5,
          }),
          L({ wave: "brown", sustain: 0.1, decay: 0.8, lowpass: 900, gain: 0.7 }),
          L({ wave: "saw", freq: 58.3, attack: 0.01, sustain: 0.4, decay: 1, lowpass: 600, gain: 0.35 }),
        ],
        { fx: { distortion: 0.3, reverb: { size: 0.8, mix: 0.35 } } },
        s,
      ),
  },
  {
    id: "stinger-win",
    name: "Stinger: win",
    category: "stinger",
    description: "Major fanfare",
    bus: "music",
    play: { spatial: false, maxVoices: 1, priority: 9 },
    make: (s = 0) =>
      recipe(
        [
          L({
            wave: "square",
            freq: A3 * 2,
            duty: 0.4,
            attack: 0.005,
            sustain: 0.1,
            decay: 0.2,
            lowpass: 4000,
            gain: 0.22,
            notes: { seq: [3, 7, 10, 15, null, 15, 19], step: 0.12 },
          }),
          L({
            wave: "triangle",
            freq: A3,
            attack: 0.02,
            sustain: 0.6,
            decay: 0.6,
            gain: 0.3,
            delay: 0.48,
            notes: { seq: [3], step: 1 },
          }),
        ],
        { fx: { reverb: { size: 0.5, mix: 0.3 } } },
        s,
      ),
  },
];

export const soundPreset = (id: string) => SOUND_PRESETS.find((p) => p.id === id);

/** A slightly different take of a recipe (numbers jittered by ±amount; deterministic per seed). */
export function mutateRecipe(r: SynthRecipe, seed: number, amount = 0.12): SynthRecipe {
  const rnd = mulberry32(seed * 7919 + 3);
  const j = (v: number) => (v === 0 ? v : v * (1 + (rnd() * 2 - 1) * amount));
  return {
    ...r,
    seed: seed + 1,
    layers: r.layers.map((l) => {
      const layer: SynthLayer = {
        ...l,
        freq: j(l.freq),
        decay: Math.max(0.005, j(l.decay)),
        sustain: l.notes || (r.length && l.sustain >= r.length) ? l.sustain : Math.max(0, j(l.sustain)),
      };
      // Optional numbers are jittered only when the layer has them (absent stays absent).
      if (l.slide !== undefined) layer.slide = j(l.slide);
      if (l.lowpass !== undefined) layer.lowpass = j(l.lowpass);
      if (l.highpass !== undefined) layer.highpass = j(l.highpass);
      if (l.vibratoSpeed !== undefined) layer.vibratoSpeed = j(l.vibratoSpeed);
      return layer;
    }),
  };
}
