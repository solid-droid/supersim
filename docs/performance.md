# SuperSim performance budgets

The target is a smooth world on a mid-range phone with 8 GB of memory (low or medium tier), and 60 fps on a
gaming laptop (high tier). These budgets are enforced by tests (`*.budget.test.ts`); the in-app benchmark
(`?bench`) measures the graphics card on a real device.

## Per frame, by tier

| | low (phones) | medium (tablets, small laptops) | high (desktops, gaming laptops) |
| --- | --- | --- | --- |
| Frame time | 33 ms (30 fps) | 16.7 ms | 16.7 ms |
| Grass blades drawn at most | 15,000 | 60,000 | 140,000 |
| Pixel ratio cap | 1 | 1.5 | the screen's own |
| Edge smoothing | FXAA | SMAA | TAA |
| Post-processing | off | grade, bloom, FXAA | + ambient occlusion (8 samples, half resolution) |
| Real lamp lights | 8, at night only | 8, at night only | 8, at night only |

Dynamic resolution lowers sharpness while frames run slow, as far as the **prefer** setting allows (Settings >
Renderer): sharpness never goes below the screen's resolution; balanced goes down to 75%, only below 60 fps
(the default); frame rate goes down to half to keep up with fast displays (the low tier).

## Picture quality (2026-10-30)

Research: Tiny Glade always uses temporal anti-aliasing (TAA), which also cleans up its shadows and ambient
occlusion, and its resolution scale goes above 100% (supersampling, 1.5× by default) with its own upscaler.

- **Edge smoothing** (Settings > look > antialiasing): taa blends slightly shifted frames (smooth and crisp; three.js
  only tracks camera and whole-object motion, so animals moving inside the shape batches may smear a touch: a
  per-instance motion pass fixes that later), smaa smooths only edges, fxaa is cheapest and softens everything.
- **Sharpen** (look > sharpen, 0..1, default 0.35): contrast-adaptive sharpening (RCAS, from AMD FSR) at the end,
  bringing back detail smoothing softens.
- **Supersample** (Renderer > supersample, 1..2): draws above the screen's resolution and scales down. 1.5 is
  about twice the work; for strong graphics cards.
- Later, for weaker machines: TAAU (draw smaller, rebuild a sharp image over frames, like Tiny Glade's upscaler).

## Shapes, nature and water

- Small shapes (under 35 cm: flower heads, stones, leaves) use cheap geometry (a sphere is 96 triangles, not 768)
  and cast no shadows. A 20 m flower bed stays under 60,000 triangles.
- Shapes that didn't change aren't sent to the graphics card again; only layers with a change upload.
- Grass and small shapes are on a detail layer that extra views of the scene skip.
- Water: one pond reflects (high tier only), drawn once per frame at 35% resolution without the detail layer;
  other ponds use the tinted surface.

## Main thread (CPU)

- A small village (two houses, a wall, a road, trees, lamps, a herd) generates in under 25 ms all together,
  measured on the build machine; its pieces stay under 4,000.
- Grass grows at most two cells (16 m square) per frame, each under 8 ms.

## The right graphics chip

Gaming laptops have two: a power-saving one (Intel) and a fast one (NVIDIA, AMD). The renderer asks for the fast
one (Settings > Renderer > graphics chip: best, or battery saver), and browsers that honour the request switch.
On Windows, Chrome and Edge run on the chip Windows assigns to the browser, whatever the page asks: set the browser
to **High performance** in Windows Settings > System > Display > Graphics and restart it. The perf overlay and
`?bench` show the chip in use and say so when it is Intel. The desktop app (Tauri, `apps/supersim/src-tauri`, run with
`bun app_dev:sim`) picks the chip itself, from Rust, before the web view starts (Chrome on Windows ignores the
page's request: crbug 369219127). Settings > Graphics chip (desktop app only) lists every chip on the machine (DXGI),
shows the one drawing and which chip each choice means, and saves the choice (best or battery saver) in the app's
config folder; saving restarts the app:

1. **Web view flag:** start WebView2 with `--force_high_performance_gpu` (set per window with
   `additional_browser_args`, which replaces Tauri's default Windows flags, so they are listed again alongside it).
   Rust reads the "graphics chip" setting at launch: best adds the flag, battery saver leaves it out. Tested
   2026-10-30 on an RTX A500 + Iris Xe laptop: with the flag the web view's GPU process runs on the NVIDIA chip,
   without it on Intel. `--use-adapter-luid` (to pick a named chip) was tried and WebView2 ignores it.
2. **Driver hints in the app:** export `NvOptimusEnablement` and `AmdPowerXpressRequestHighPerformance` from the
   executable (`#[no_mangle] pub static` in Rust), as other WebView2 game exporters do.
3. **Check it worked:** the perf overlay shows the chip in use; tested on a dual-GPU laptop (NVIDIA panel or
   `nvidia-smi` shows the app). If neither works on some machine, the overlay keeps pointing at Windows Settings.

Not done: writing Windows' own per-app preference for the shared WebView2 runtime, since that would switch every
WebView2 app on the machine.

Frames run at the display's refresh rate (60, 120, 144 Hz…): nothing caps them. Dynamic resolution aims for that
rate (measured at start; Settings > Renderer > target fps overrides it).

## How to measure on a device

1. Open the app with `?bench` (for example `http://localhost:1470/?bench`) and keep the window in front.
2. It adds a test village, measures the graphics card with each costly feature switched off in turn, shows a
   table, then removes the village and puts every setting back. Nothing is saved.
3. `?perf` opens the perf overlay with graphics card timing on.

The gap between "everything on" and a row is what that feature costs on this device.
