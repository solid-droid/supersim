# SuperSim Voice & Emotion Engine Architecture

## 1. Executive Summary

This specification outlines the architecture for a lightweight, high-performance **Voice & Emotion Engine** designed specifically for **SuperSim**. 

Instead of relying on heavy neural voice-to-voice models (which consume gigabytes of VRAM and 50–80% CPU/GPU, conflicting with 3D rendering and physics), SuperSim adopts an **Acoustic Phonetics & Digital Signal Processing (DSP)** approach:
1. **Source Generation:** Ultra-lightweight text-to-speech via **Paradee** (~8.5 MB ONNX, CPU-only) or live user microphone audio.
2. **Algorithmic Emotion & Character Engine:** A low-overhead, sub-millisecond DSP transformation pipeline that shifts formants, modulates pitch contours, manipulates spectral tilt, and injects expressive paralinguistic artifacts (laughter, sighs, gasps, coughs).
3. **Execution Runtime:** Executes inside a browser/Tauri `AudioWorklet` (or compiled Rust WASM in `crates/sim-native`), consuming **0 MB VRAM** and **<1% CPU**, maintaining a consistent 60 FPS frame rate.

---

## 2. Pipeline Overview

```
                        ┌─────────────────────────────────────────────────────────┐
                        │                       AUDIO INPUT                       │
                        │    Paradee TTS (24 kHz)   OR   Microphone / User Audio  │
                        └────────────────────────────┬────────────────────────────┘
                                                     │
                                                     ▼
                        ┌─────────────────────────────────────────────────────────┐
                        │          LAYER 1: TONE & CHARACTER TRANSMUTATION        │
                        │    - Pitch ($f_0$) Transposition (Semitones)            │
                        │    - Formant Frequency Warping (Vocal Tract Scaling)    │
                        │    - Character Presets (Female, Male, Monster, Robot)   │
                        └────────────────────────────┬────────────────────────────┘
                                                     │
                                                     ▼
                        ┌─────────────────────────────────────────────────────────┐
                        │          LAYER 2: EMOTION & PROSODY MODULATION          │
                        │    - Pitch Contour Warping (Polynomial Intonation)      │
                        │    - Dynamic Time Warping (WSOLA Tempo Adjustment)      │
                        │    - Spectral Tilt & Harmonic Saturation (Vocal Strain) │
                        │    - Aspirate Noise Injection (Breathiness / Tremor)    │
                        └────────────────────────────┬────────────────────────────┘
                                                     │
                                                     ▼
                        ┌─────────────────────────────────────────────────────────┐
                        │          LAYER 3: PARALINGUISTIC EXPRESSIONS            │
                        │    - Laughter Envelope Modulator (5 Hz Glottal Pulses)  │
                        │    - Granular Exhale/Inhale Primitives (Sighs, Gasps)   │
                        │    - Formant-Matched Cross-Fading                       │
                        └────────────────────────────┬────────────────────────────┘
                                                     │
                                                     ▼
                        ┌─────────────────────────────────────────────────────────┐
                        │          LAYER 4: SPATIAL & ENVIRONMENTAL UTILITIES     │
                        │    - 3D HRTF Spatialization (Web Audio PannerNode)      │
                        │    - Dynamic Occlusion (Raycast Low-Pass Muffling)      │
                        │    - World Environment Filters (Reverb, Comms/Radio)    │
                        └────────────────────────────┬────────────────────────────┘
                                                     │
                                                     ▼
                                            FINAL AUDIO OUTPUT
                                        (Entity 3D Spatial Audio)
```

---

## 3. Algorithmic Detail by Layer

### Layer 1: Tone & Character Transmutation (Formants + Pitch)

Standard resampling or naive pitch-shifting causes the "chipmunk" or "slowed-tape" effect. In biological vocal tracts, pitch and formants are decoupled:
* **Fundamental Frequency ($f_0$):** Rate of vocal cord vibration (pitch).
* **Formants ($F_1, F_2, F_3$):** Resonance peaks of the vocal tract tube (throat, mouth, nasal cavity). Vocal tract length determines character size and gender perception.

#### Algorithm: Formant-Preserving Phase Vocoder / PSOLA
* **Pitch Shifting:** Scale the fundamental frequency $f_0 \rightarrow \alpha \cdot f_0$.
* **Formant Scaling ($VTLP$ - Vocal Tract Length Perturbation):** Warp the spectral envelope by a scale factor $\beta$:
  $$S'(\omega) = S(\beta \cdot \omega)$$

#### Character Archetype Presets
| Preset | Pitch ($f_0$) Offset | Formant Scale ($\beta$) | Secondary DSP Effects |
|---|---|---|---|
| **Adult Male** | Neutral ($0\text{ st}$) | $1.0\times$ (Neutral) | Clean pass |
| **Adult Female** | $+5\text{ to }+8\text{ st}$ | $+15\%\text{ to }+20\%$ ($1.15\times$) | Gentle high-shelf brightness |
| **Child / Small Creature** | $+10\text{ to }+14\text{ st}$ | $+30\%\text{ to }+40\%$ ($1.35\times$) | Fast transients |
| **Giant / Monster / Golem** | $-8\text{ to }-14\text{ st}$ | $-25\%\text{ to }-35\%$ ($0.70\times$) | 2nd-order sub-harmonic distortion, bass resonance |
| **Goblin / Bird** | $+12\text{ to }+18\text{ st}$ | $+40\%\text{ to }+55\%$ ($1.45\times$) | $10\text{ Hz}$ vibrato/flutter LFO |
| **Robot / Cyborg** | Quantized to monotone | $1.0\times$ | Phase vocoder zero-phase robotization + Ring mod ($45\text{ Hz}$) |

---

### Layer 2: Emotion & Prosody Modulation

Human vocal emotion is physically expressed through predictable acoustic correlates. This layer modifies the prosody without modifying the phoneme text.

#### 1. Pitch Contour Warping (Polynomial Intonation)
Emotion modifies the intonation curve over the sentence normalized duration $t \in [0, 1]$:
$$f_0(t) = \text{base\_pitch} \cdot \big(1 + \Delta f_0(t)\big)$$
* **Sadness/Depression:** Drooping curve $\Delta f_0(t) = -k \cdot t^2$ (falling intonation, monotone reduction).
* **Excitement/Surprise:** Rising curve $\Delta f_0(t) = +k \cdot t$ with high variance peaks.

#### 2. Dynamic Time Warping (WSOLA Tempo Control)
Waveform Similarity Overlap-Add adjusts playback tempo by $\pm 30\%$ without altering pitch or formant structures.

#### 3. Spectral Tilt & Saturation
* **High-Arousal (Anger, Panic):** High glottal closing velocity increases high-frequency energy. Boost $2\text{--}4\text{ kHz}$ by $+4\text{ to }+8\text{ dB}$; add soft-clipping saturation to simulate vocal cord strain.
* **Low-Arousal (Sadness, Calm):** Cut frequencies $>3\text{ kHz}$ with a $6\text{ dB/octave}$ low-pass slope to simulate reduced vocal effort.

#### 4. Aspirate Noise Injection & Jitter
* **Whisper:** Remove $f_0$ harmonics completely; multiply the extracted spectral envelope with shaped pink/white noise.
* **Fear / Panic:** Inject low-frequency micro-jitter ($6\text{--}8\text{ Hz}$ frequency modulation, depth $2\text{--}4\%$) to simulate vocal cord tremor.

#### Emotional Preset Mapping
| Emotion | Pitch Envelope | Tempo ($\Delta t$) | Spectral Tilt | Micro-Jitter / Turbulence |
|---|---|---|---|---|
| **Angry** | Dynamic peaks, elevated mean | $+20\%$ (Rushed) | $+6\text{ dB}$ at $2.5\text{ kHz}$ (Harsh) | Fast-attack dynamic compression |
| **Sad** | Flat contour, drooping cadence | $-20\%$ (Slowed) | $-6\text{ dB}$ at $3\text{ kHz}$ (Muffled) | Soft dynamic decay |
| **Panicked** | High mean, erratic contour | $+25\%$ (Erratic) | Boosted $>4\text{ kHz}$ | $7\text{ Hz}$ pitch tremor + aspirate noise |
| **Happy** | Bouncing melodic peaks | $+10\%$ (Brisk) | Neutral/Warm brightness | High dynamic range |
| **Whisper** | Unvoiced (No fundamental $f_0$) | Deliberate pacing | High-pass filtered at $500\text{ Hz}$ | $100\%$ aspirate noise replacement |

---

### Layer 3: Paralinguistic Expressions (Laughter, Sighs, Gasps)

#### A. The Laughter Envelope Modulator
When humans laugh during speech, the diaphragm pulsates rhythmically.
* **Algorithm:** Apply an asymmetric $5\text{ Hz}$ amplitude modulation (tremolo) coupled in-phase with a $5\text{ Hz}$ pitch bounce ($+1.5\text{ semitones}$ vibrato) across sustained vowel portions.
* **Result:** Turns normal speech into authentic "chuckle-talk" without requiring separate audio recordings.

#### B. Granular Primitives (Sighs, Gasps, Coughs)
* Maintain a tiny, compressed sprite bank ($<1\text{ MB}$ total) containing neutral aerodynamic recordings:
  - `gasp_in.pcm`
  - `sigh_exhale.pcm`
  - `throat_clear.pcm`
  - `cough.pcm`
* **Formant Matching:** When triggered, the raw sprite is passed through the character's active formant filter (from Layer 1) so a monster's sigh sounds deep and massive while a fairy's sigh sounds tiny and breathy.
* **Cross-Fade:** Seamlessly stitched before or after the dialogue with a $20\text{ ms}$ equal-power cross-fade.

---

### Layer 4: Spatial & Environmental Utilities

SuperSim already runs Three.js and Rapier WASM physics; Layer 4 hooks audio directly into the 3D scene:

1. **Rapier Raycast Occlusion:**
   * Cast a ray between the listening player camera and the speaking entity.
   * If an obstacle (wall, terrain) intersects the ray, dynamically drop an audio low-pass filter to $600\text{--}900\text{ Hz}$ (acoustic dampening through solid matter).
2. **HRTF 3D Spatialization:**
   * Feed output into Web Audio's `PannerNode` with HRTF panning, distance model (`inverse`, rolloff $1.0$), and listener orientation.
3. **Environment DSP Profiles:**
   * **Cave / Dungeon:** Convolution reverb with long tail ($2.5\text{ s}$).
   * **Interior Room:** Early reflections only ($0.3\text{ s}$).
   * **Radio / Helmet Comm:** Bandpass ($300\text{ Hz} - 3.4\text{ kHz}$) + $8\text{-bit}$ bitcrusher.

---

## 4. Performance & Resource Budget

| Metric | Neural Voice Conversion (Diffusion / LLM) | SuperSim Algorithmic Emotion Engine |
|---|---|---|
| **GPU / VRAM Consumption** | $2\text{--}8\text{ GB}$ VRAM | **0 MB VRAM (0% GPU load)** |
| **CPU Utilization** | $40\text{--}80\%$ across multiple cores | **$<1\%$ on a single audio thread** |
| **Inference Latency** | $200\text{--}800\text{ ms}$ | **$<2\text{ ms}$ (Real-time streamable)** |
| **Binary / Asset Footprint** | $500\text{ MB} - 4\text{ GB}$ | **Paradee (~8.5 MB) + Primitives (~1 MB)** |
| **Determinism** | Non-deterministic, hallucination risk | **100% deterministic & repeatable** |
| **Platform Compatibility** | High-end desktop only | **Browser, Tauri Desktop, Android** |

---

## 5. Integration Architecture within SuperSim

* **Audio Service:** Integrated into `packages/plugins/audio` (`engine.ts`, `synth.ts`).
* **Entity Mind Component:** `packages/plugins/mind` triggers dialogue lines tagged with emotional states:
  ```json
  {
    "speaker": "entity-42",
    "characterPreset": "monster",
    "emotion": "angry",
    "expression": "sigh",
    "text": "You should not have entered this cavern."
  }
  ```
* **Work Bench Rigging:** Game Masters can preview, tweak, and save custom character vocal profiles (pitch, formant ratio, spectral tilt) in the Work Bench under the entity inspector.
