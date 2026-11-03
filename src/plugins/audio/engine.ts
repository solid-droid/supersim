import { renderSynth } from "./synth/synth.ts";
import type { SoundBus, SynthRecipe } from "./synth/types.ts";

export interface PlayOptions {
  readonly bus?: SoundBus;
  readonly volume?: number;
  /** Playback-rate multiplier (lower = heavier). */
  readonly pitch?: number;
  /** World position (m): the sound comes from there, quieter with distance. */
  readonly at?: readonly [number, number, number];
}

/** Ambience fades this fast (seconds to settle) when the mix changes (day to night). */
const FADE = 1.5;

/**
 * The audio engine (plan P4.8, ported ideas from the legacy audio system): buses under a master gain, recipes
 * rendered once to buffers (they're deterministic, so a recipe is its own cache key), 3D sounds placed in the world
 * with the camera as listener, and looping ambience layers whose weights crossfade.
 */
export function createAudioEngine() {
  const state: { context?: AudioContext; master?: GainNode; buses?: Record<SoundBus, GainNode> } = {};
  const buffers = new Map<string, AudioBuffer>();
  const loops = new Map<string, { source: AudioBufferSourceNode; gain: GainNode }>();
  const keyOf = (recipe: SynthRecipe) => JSON.stringify(recipe);

  const bufferFor = (recipe: SynthRecipe): AudioBuffer | undefined => {
    const context = state.context;
    if (!context) return undefined;
    const key = keyOf(recipe);
    let buffer = buffers.get(key);
    if (!buffer) {
      const samples = renderSynth(recipe, context.sampleRate);
      buffer = context.createBuffer(1, Math.max(1, samples.length), context.sampleRate);
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
      buffers.set(key, buffer);
    }
    return buffer;
  };

  return {
    /** Browsers allow audio only after a touch or click: call this from the first one. */
    start(): void {
      if (state.context || typeof AudioContext === "undefined") return;
      const context = new AudioContext();
      const master = context.createGain();
      master.connect(context.destination);
      const bus = () => {
        const gain = context.createGain();
        gain.connect(master);
        return gain;
      };
      state.context = context;
      state.master = master;
      state.buses = { sfx: bus(), ambience: bus(), ui: bus(), music: bus() };
    },

    get started(): boolean {
      return state.context !== undefined;
    },

    setVolume(bus: SoundBus | "master", volume: number): void {
      const gain = bus === "master" ? state.master : state.buses?.[bus];
      if (gain) gain.gain.value = volume;
    },

    play(recipe: SynthRecipe, options: PlayOptions = {}): void {
      const context = state.context;
      const buffer = bufferFor(recipe);
      const bus = state.buses?.[options.bus ?? "sfx"];
      if (!context || !buffer || !bus) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = options.pitch ?? 1;
      const gain = context.createGain();
      gain.gain.value = options.volume ?? 1;
      if (options.at) {
        const panner = context.createPanner();
        panner.panningModel = "equalpower";
        panner.distanceModel = "inverse";
        panner.refDistance = 4;
        panner.maxDistance = 120;
        panner.positionX.value = options.at[0];
        panner.positionY.value = options.at[1];
        panner.positionZ.value = options.at[2];
        source.connect(gain).connect(panner).connect(bus);
      } else source.connect(gain).connect(bus);
      source.start();
    },

    /** Where the listener is and which way it faces (the camera), in world metres. */
    listen(position: readonly [number, number, number], forward: readonly [number, number, number]): void {
      const listener = state.context?.listener;
      if (!listener?.positionX) return;
      listener.positionX.value = position[0];
      listener.positionY.value = position[1];
      listener.positionZ.value = position[2];
      listener.forwardX.value = forward[0];
      listener.forwardY.value = forward[1];
      listener.forwardZ.value = forward[2];
    },

    /** Looping ambience layers by name and weight (0 fades a layer out); recipes are rendered on first use. */
    ambience(
      layers: readonly { readonly name: string; readonly recipe: SynthRecipe; readonly weight: number }[],
    ): void {
      const context = state.context;
      const bus = state.buses?.ambience;
      if (!context || !bus) return;
      for (const { name, recipe, weight } of layers) {
        let loop = loops.get(name);
        if (!loop && weight > 0.01) {
          const buffer = bufferFor(recipe);
          if (!buffer) continue;
          const source = context.createBufferSource();
          source.buffer = buffer;
          source.loop = true;
          const gain = context.createGain();
          gain.gain.value = 0;
          source.connect(gain).connect(bus);
          source.start();
          loop = { source, gain };
          loops.set(name, loop);
        }
        loop?.gain.gain.setTargetAtTime(weight, context.currentTime, FADE / 3);
      }
    },

    dispose(): void {
      for (const loop of loops.values()) loop.source.stop();
      loops.clear();
      void state.context?.close();
    },
  };
}

export type AudioEngine = ReturnType<typeof createAudioEngine>;
