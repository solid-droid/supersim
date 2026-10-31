/** Sound recipe types, ported from the legacy engine (assets/sound.ts). */
export type SoundBus = "music" | "sfx" | "ambience" | "ui";
export type SynthWave =
  | "square"
  | "saw"
  | "sine"
  | "triangle"
  | "noise"
  | "white"
  | "pink"
  | "brown"
  | "none";
export const SYNTH_WAVES: readonly SynthWave[] = [
  "square",
  "saw",
  "sine",
  "triangle",
  "noise",
  "white",
  "pink",
  "brown",
  "none",
];

/** One voice of a synth recipe (all times in seconds, frequencies in Hz). */
export interface SynthLayer {
  id: string;
  name?: string;
  /** Default true. */
  enabled?: boolean;
  wave: SynthWave;
  /** Envelope: linear attack → sustain (with optional punch) → linear decay. */
  attack: number;
  sustain: number;
  decay: number;
  /** 0..1 extra loudness at the start of sustain, fading out over it. */
  punch?: number;
  /** Start frequency. */
  freq: number;
  /** Pitch slide in octaves per second (negative = falling). */
  slide?: number;
  /** Change of slide, octaves per second². */
  deltaSlide?: number;
  /** A falling slide cuts the sound off below this frequency (sfxr style). */
  minFreq?: number;
  /** Vibrato depth (semitones) and speed (Hz). */
  vibratoDepth?: number;
  vibratoSpeed?: number;
  /** Jump by `semitones` after `at` seconds (coin / power-up). */
  arpeggio?: { at: number; semitones: number };
  /** Square wave duty 0..1 (default 0.5) and its change per second. */
  duty?: number;
  dutySweep?: number;
  /** Restart pitch (not the envelope) every `repeat` seconds. */
  repeat?: number;
  /** Resonant lowpass cutoff (Hz; unset = off), its sweep in octaves per second, resonance 0..1. */
  lowpass?: number;
  lowpassSweep?: number;
  resonance?: number;
  /** Highpass cutoff (Hz; unset = off). */
  highpass?: number;
  /** Slow filter wobble: depth in octaves, speed in Hz (wind, water). */
  filterLfo?: { depth: number; speed: number };
  /** Amplitude wobble: depth 0..1, speed in Hz. */
  tremolo?: { depth: number; speed: number };
  /** Random clicks / pops per second (fire crackle, rain drops). */
  crackle?: number;
  /** Linear gain 0..1+. */
  gain: number;
  /** Seconds before the layer starts. */
  delay?: number;
  /**
   * Note sequence (music / chirps): every `step` seconds the envelope restarts with the pitch shifted by the step's
   * semitones; null = rest (the previous note keeps decaying).
   */
  notes?: { seq: (number | null)[]; step: number };
}

export interface SoundFx {
  /** 0..1 soft-clip drive. */
  distortion?: number;
  /** 0..1 bit / sample-rate crush. */
  crush?: number;
  /** Master filters (Hz). */
  lowpass?: number;
  highpass?: number;
  /** Echo: time (s), feedback 0..0.95, mix 0..1. */
  delay?: { time: number; feedback: number; mix: number };
  /** Room: size 0..1, mix 0..1, damping 0..1 (default 0.5). */
  reverb?: { size: number; mix: number; damping?: number };
}

export interface SynthRecipe {
  layers: SynthLayer[];
  fx?: SoundFx;
  /** Forced length in seconds (loops: the loop length; tails wrap around). Unset = from the layers + effect tails. */
  length?: number;
  /** Noise seed. Default 1. */
  seed?: number;
}
