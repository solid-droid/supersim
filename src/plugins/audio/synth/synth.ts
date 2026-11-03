/**
 * Procedural sound synthesis (sfxr / jsfxr style, plus layering and a small effect rack). Pure TS, no Web Audio:
 * `renderSynth(recipe, sampleRate)` returns mono Float32 samples. Deterministic — the same recipe and sample
 * rate always produce the same samples (noise comes from a seeded generator), so recipes are the source of truth
 * and rendered buffers are only a cache.
 */
import type { SoundFx, SynthLayer, SynthRecipe } from "./types.ts";

const TAU = Math.PI * 2;
/** Longest render (s): guards hand-edited recipes. */
export const MAX_SYNTH_SECONDS = 30;

/** Small fast seeded PRNG (mulberry32) → [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const on = (l: SynthLayer) => l.enabled !== false;

/** Seconds a layer sounds (delay + envelope, or its note sequence + the last envelope). */
export function layerLength(l: SynthLayer): number {
  const env = Math.max(0, l.attack) + Math.max(0, l.sustain) + Math.max(0, l.decay);
  const seq = l.notes && l.notes.seq.length && l.notes.step > 0 ? l.notes.seq.length * l.notes.step : 0;
  return Math.max(0, l.delay ?? 0) + (seq ? Math.max(seq, env) : env);
}

/** Seconds of tail the effects add after the dry sound ends. */
export function fxTail(fx: SoundFx | undefined): number {
  if (!fx) return 0;
  let t = 0;
  if (fx.reverb && fx.reverb.mix > 0) t = Math.max(t, 0.3 + clamp(fx.reverb.size, 0, 1) * 2.2);
  if (fx.delay && fx.delay.mix > 0 && fx.delay.time > 0) {
    const fb = clamp(fx.delay.feedback, 0, 0.95);
    const repeats = fb > 0.01 ? Math.log(0.02) / Math.log(fb) : 1;
    t = Math.max(t, Math.min(4, fx.delay.time * (repeats + 1)));
  }
  return t;
}

/** Total length in seconds (forced loop length, or layers + effect tails), capped at MAX_SYNTH_SECONDS. */
export function synthLength(r: SynthRecipe): number {
  if (r.length && r.length > 0) return Math.min(MAX_SYNTH_SECONDS, r.length);
  let dry = 0;
  for (const l of r.layers) if (on(l)) dry = Math.max(dry, layerLength(l));
  return Math.min(MAX_SYNTH_SECONDS, Math.max(0.01, dry + fxTail(r.fx)));
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Zero-delay-feedback state-variable filter (Simper / Cytomic): stable at any cutoff below Nyquist. */
class Svf {
  private ic1 = 0;
  private ic2 = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 2;
  low = 0;
  band = 0;
  high = 0;
  set(cutoff: number, resonance: number, sr: number) {
    const fc = clamp(cutoff, 10, sr * 0.49);
    const g = Math.tan((Math.PI * fc) / sr);
    this.k = 2 - 2 * clamp(resonance, 0, 0.98);
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  run(v0: number) {
    const v3 = v0 - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.low = v2;
    this.band = v1;
    this.high = v0 - this.k * v1 - v2;
  }
}

/** Index of the note sounding at step k (the last non-rest at or before k), or -1. */
function noteIndexTable(seq: (number | null)[]): Int32Array {
  const out = new Int32Array(seq.length);
  let last = -1;
  for (let i = 0; i < seq.length; i++) {
    if (seq[i] !== null && seq[i] !== undefined && Number.isFinite(seq[i] as number)) last = i;
    out[i] = last;
  }
  return out;
}

function envelope(l: SynthLayer, t: number): number {
  const a = Math.max(0, l.attack),
    s = Math.max(0, l.sustain),
    d = Math.max(0, l.decay);
  if (t < 0) return 0;
  if (t < a) return t / a;
  const ts = t - a;
  if (ts < s) return 1 + (l.punch ?? 0) * 2 * (1 - ts / Math.max(1e-6, s));
  const td = ts - s;
  if (td < d) return 1 - td / d;
  return 0;
}

/** Render one layer into `out` (added). */
function renderLayer(l: SynthLayer, sr: number, out: Float32Array, seed: number) {
  const rnd = mulberry32(seed);
  const start = Math.round(Math.max(0, l.delay ?? 0) * sr);
  const n = out.length - start;
  if (n <= 0) return;
  const notes = l.notes && l.notes.seq.length && l.notes.step > 0 ? l.notes : null;
  const table = notes ? noteIndexTable(notes.seq) : null;
  const envLen = Math.max(0, l.attack) + Math.max(0, l.sustain) + Math.max(0, l.decay);
  const end = notes ? notes.seq.length * notes.step + envLen : envLen;
  const noise = new Float32Array(32);
  for (let i = 0; i < 32; i++) noise[i] = rnd() * 2 - 1;
  let phase = 0;
  // pink (Paul Kellet) / brown state
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0,
    brown = 0;
  const lp = l.lowpass && l.lowpass > 0 ? new Svf() : null;
  const hp = l.highpass && l.highpass > 0 ? new Svf() : null;
  const res = clamp(l.resonance ?? 0, 0, 0.95);
  if (hp) hp.set(l.highpass!, 0, sr);
  let crackEnv = 0,
    crackAmp = 0;
  const crackP = (l.crackle ?? 0) / sr;
  const slide = l.slide ?? 0,
    dslide = l.deltaSlide ?? 0;
  const vibD = l.vibratoDepth ?? 0,
    vibS = l.vibratoSpeed ?? 0;
  const duty0 = l.duty ?? 0.5,
    dutyS = l.dutySweep ?? 0;
  const gain = l.gain;
  let cut = false;
  const pitched = l.wave !== "white" && l.wave !== "pink" && l.wave !== "brown" && l.wave !== "none";
  let f = 0;
  const lpMoves = !!(lp && (l.lowpassSweep || l.filterLfo));
  if (lp && !lpMoves) lp.set(l.lowpass!, res, sr);
  let trem = 1;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    if (t > end) break;
    // note + envelope time
    let et = t;
    let semis = 0;
    if (notes && table) {
      const k = Math.floor(t / notes.step);
      const j = (k < table.length ? table[k] : table[table.length - 1]) ?? -1;
      if (j < 0) continue;
      semis = (notes.seq[j] ?? 0) as number;
      et = t - j * notes.step;
      if (k < table.length && j === k && et < 1 / sr) cut = false; // a new note re-opens a cut slide
    }
    const env = envelope(l, et);
    if (env <= 0) continue;
    // pitch (control rate: every 4 samples; unpitched noise skips it)
    if (pitched) {
      if ((i & 3) === 0 || et < 4 / sr) {
        const ft = l.repeat && l.repeat > 0 ? et % l.repeat : et;
        f = l.freq * 2 ** (semis / 12 + slide * ft + 0.5 * dslide * ft * ft);
        if (l.minFreq && f < l.minFreq && slide < 0) cut = true;
        if (l.arpeggio && ft >= l.arpeggio.at) f *= 2 ** (l.arpeggio.semitones / 12);
        if (vibD) f *= 2 ** ((vibD / 12) * Math.sin(TAU * vibS * t));
        f = clamp(f, 1, sr * 0.45) / sr;
      }
      if (cut) continue;
      phase += f;
      if (phase >= 1) {
        phase -= Math.floor(phase);
        if (l.wave === "noise") for (let q = 0; q < 32; q++) noise[q] = rnd() * 2 - 1;
      }
    }
    let s: number;
    switch (l.wave) {
      case "square": {
        const duty = clamp(duty0 + dutyS * et, 0.02, 0.98);
        s = phase < duty ? 0.6 : -0.6;
        break;
      }
      case "saw":
        s = (2 * phase - 1) * 0.7;
        break;
      case "sine":
        s = Math.sin(TAU * phase);
        break;
      case "triangle":
        s = phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase;
        break;
      case "noise":
        s = noise[Math.floor(phase * 32) & 31] ?? 0;
        break;
      case "white":
        s = rnd() * 2 - 1;
        break;
      case "pink": {
        const w = rnd() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        s = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
        break;
      }
      case "brown": {
        const w = rnd() * 2 - 1;
        brown = (brown + 0.02 * w) / 1.02;
        s = brown * 3.5;
        break;
      }
      default:
        s = 0;
    }
    if (crackP > 0) {
      if (rnd() < crackP) {
        crackEnv = 1;
        crackAmp = 0.4 + rnd() * 0.6;
      }
      if (crackEnv > 0.001) {
        s += (rnd() * 2 - 1) * crackEnv * crackAmp;
        crackEnv *= 0.993;
      }
    }
    if (lp) {
      if (lpMoves && (i & 15) === 0) {
        let c = l.lowpass! * 2 ** ((l.lowpassSweep ?? 0) * et);
        if (l.filterLfo) c *= 2 ** (l.filterLfo.depth * Math.sin(TAU * l.filterLfo.speed * t));
        lp.set(c, res, sr);
      }
      lp.run(s);
      s = lp.low;
    }
    if (hp) {
      hp.run(s);
      s = hp.high;
    }
    if (l.tremolo) {
      if ((i & 7) === 0)
        trem = 1 - clamp(l.tremolo.depth, 0, 1) * 0.5 * (1 + Math.sin(TAU * l.tremolo.speed * t));
      s *= trem;
    }
    out[start + i] = (out[start + i] ?? 0) + s * env * gain;
  }
}

/** Freeverb-style mono room (8 damped combs + 4 allpasses), deterministic. */
function reverb(buf: Float32Array, sr: number, size: number, mix: number, damping: number) {
  const scale = sr / 44100;
  const room = 0.7 + clamp(size, 0, 1) * 0.28;
  const damp = clamp(damping, 0, 1) * 0.4;
  const keep = 1 - damp;
  const cb = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(
    (x) => new Float32Array(Math.max(1, Math.round(x * scale * (0.6 + size * 0.6)))),
  );
  const ci = new Int32Array(8);
  const cs = new Float64Array(8);
  const ab = [556, 441, 341, 225].map((x) => new Float32Array(Math.max(1, Math.round(x * scale))));
  const ai = new Int32Array(4);
  const wetGain = 0.045;
  const dry = 1 - mix * 0.5,
    wet = mix * 3;
  for (let n = 0; n < buf.length; n++) {
    const x = buf[n] ?? 0;
    let acc = 0;
    for (let c = 0; c < 8; c++) {
      const b = cb[c] as Float32Array;
      const i = ci[c] ?? 0;
      const y = b[i] ?? 0;
      cs[c] = y * keep + (cs[c] ?? 0) * damp;
      b[i] = x + (cs[c] ?? 0) * room;
      ci[c] = i + 1 === b.length ? 0 : i + 1;
      acc += y;
    }
    acc *= wetGain;
    for (let c = 0; c < 4; c++) {
      const b = ab[c] as Float32Array;
      const i = ai[c] ?? 0;
      const y = b[i] ?? 0;
      b[i] = acc + y * 0.5;
      ai[c] = i + 1 === b.length ? 0 : i + 1;
      acc = y - acc;
    }
    buf[n] = x * dry + acc * wet;
  }
}

function applyFx(buf: Float32Array, sr: number, fx: SoundFx) {
  if (fx.distortion && fx.distortion > 0) {
    const k = 1 + clamp(fx.distortion, 0, 1) * 24;
    const norm = 1 / Math.tanh(k);
    for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh((buf[i] ?? 0) * k) * norm;
  }
  if (fx.crush && fx.crush > 0) {
    const c = clamp(fx.crush, 0, 1);
    const levels = 2 ** (16 - c * 13);
    const hold = 1 + Math.floor(c * 15);
    let held = 0;
    for (let i = 0; i < buf.length; i++) {
      if (i % hold === 0) held = Math.round((buf[i] ?? 0) * levels) / levels;
      buf[i] = held;
    }
  }
  if (fx.lowpass && fx.lowpass > 0) {
    const f = new Svf();
    f.set(fx.lowpass, 0.1, sr);
    for (let i = 0; i < buf.length; i++) f.run(buf[i] ?? 0), (buf[i] = f.low);
  }
  if (fx.highpass && fx.highpass > 0) {
    const f = new Svf();
    f.set(fx.highpass, 0, sr);
    for (let i = 0; i < buf.length; i++) f.run(buf[i] ?? 0), (buf[i] = f.high);
  }
  if (fx.delay && fx.delay.mix > 0 && fx.delay.time > 0) {
    const d = Math.max(1, Math.round(fx.delay.time * sr));
    const fb = clamp(fx.delay.feedback, 0, 0.95);
    const line = new Float32Array(d);
    let p = 0;
    for (let i = 0; i < buf.length; i++) {
      const y = line[p] ?? 0;
      line[p] = (buf[i] ?? 0) + y * fb;
      p = (p + 1) % d;
      buf[i] = (buf[i] ?? 0) + y * fx.delay.mix;
    }
  }
  if (fx.reverb && fx.reverb.mix > 0)
    reverb(buf, sr, fx.reverb.size, clamp(fx.reverb.mix, 0, 1), fx.reverb.damping ?? 0.5);
}

/**
 * Render a recipe to mono samples. Loops (`length` set) render an extra tail and fold it onto the start, so
 * echoes / reverb wrap around seamlessly. Peaks above 0.98 are normalised down (never up).
 */
export function renderSynth(r: SynthRecipe, sampleRate: number): Float32Array {
  const sr = Math.max(3000, Math.round(sampleRate));
  const len = Math.max(1, Math.round(synthLength(r) * sr));
  const looped = !!(r.length && r.length > 0);
  const tail = looped ? Math.round(Math.min(len, fxTail(r.fx) * sr)) : 0;
  const buf = new Float32Array(len + tail);
  const seed = (r.seed ?? 1) >>> 0;
  r.layers.forEach((l, i) => {
    if (on(l) && l.gain !== 0) renderLayer(l, sr, buf, (seed * 2654435761 + i * 40503) >>> 0);
  });
  if (r.fx) applyFx(buf, sr, r.fx);
  let out = buf;
  if (tail) {
    out = buf.slice(0, len);
    for (let i = 0; i < tail; i++) out[i % len] = (out[i % len] ?? 0) + (buf[len + i] ?? 0);
  }
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const a = Math.abs(out[i] ?? 0);
    if (a > peak) peak = a;
    if (!Number.isFinite(out[i])) out[i] = 0;
  }
  if (peak > 0.98) {
    const k = 0.98 / peak;
    for (let i = 0; i < out.length; i++) out[i] = (out[i] ?? 0) * k;
  }
  return out;
}

/** Min / max per column for a waveform drawing (`columns` pairs: [min0, max0, min1, max1, …]). */
export function waveformPeaks(samples: Float32Array, columns: number): Float32Array {
  const c = Math.max(1, Math.floor(columns));
  const out = new Float32Array(c * 2);
  const per = samples.length / c;
  for (let x = 0; x < c; x++) {
    const a = Math.floor(x * per),
      b = Math.max(a + 1, Math.floor((x + 1) * per));
    let lo = 0,
      hi = 0;
    for (let i = a; i < b && i < samples.length; i++) {
      const v = samples[i] ?? 0;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    out[x * 2] = lo;
    out[x * 2 + 1] = hi;
  }
  return out;
}

/** Root-mean-square level of samples (tests / meters). */
export function rms(samples: Float32Array): number {
  let s = 0;
  for (let i = 0; i < samples.length; i++) s += (samples[i] ?? 0) ** 2;
  return samples.length ? Math.sqrt(s / samples.length) : 0;
}

/** Encode mono float samples as a 16-bit PCM WAV file (export / tests). */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + n * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(clamp(samples[i] ?? 0, -1, 1) * 32767), true);
  return new Uint8Array(buf);
}
