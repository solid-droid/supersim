import { definePlugin } from "@sq/sim-core";
import { PiecesBuilt } from "@sq/sim-plugin-build";
import type { RenderService } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import type { UiRegistry } from "@sq/sim-ui";
import { AudioLines } from "lucide-react";
import { createAudioEngine } from "./engine.ts";
import type { AudioService } from "./index.ts";
import { resolve, type SavedSound, soundPreset } from "./sounds.ts";
import { SoundStudio } from "./studio.tsx";

const AudioSettings = s.struct({
  sound: s.bool(true),
  master: s.float(0.8, { min: 0, max: 1 }),
  effects: s.float(0.8, { min: 0, max: 1 }),
  ambience: s.float(0.35, { min: 0, max: 1 }),
  /** Sounds made in the Sound Studio: id → name and recipe. */
  sounds: s.record(s.json({})),
  /** Which studio sound plays for an event ("place:stone" → id); unlinked events use the defaults. */
  links: s.record(s.string()),
});

/** At most one build sound this often (ms): a big rebuild is one sound, not a burst. */
const SOUND_GAP_MS = 70;

export const audioModule = definePlugin({
  settings: AudioSettings,
  setup(ctx) {
    const settings = ctx.liveSettings();
    const engine = createAudioEngine();
    const start = () => {
      engine.start();
      applyVolumes();
    };
    window.addEventListener("pointerdown", start, { capture: true });
    const applyVolumes = () => {
      engine.setVolume("master", settings.sound ? settings.master : 0);
      engine.setVolume("sfx", settings.effects);
      engine.setVolume("ui", settings.effects);
      engine.setVolume("ambience", settings.ambience);
    };
    ctx.onSettingsChange(applyVolumes);

    const counter = { variation: 0 };
    const service: AudioService = {
      event(name, at) {
        const sound = resolve(
          name,
          settings.links,
          settings.sounds as Readonly<Record<string, SavedSound>>,
          counter.variation++,
        );
        if (sound)
          engine.play(sound.recipe, { pitch: sound.pitch, volume: sound.volume, ...(at ? { at } : {}) });
      },
      play: (recipe, at) => engine.play(recipe, at ? { at } : {}),
    };
    ctx.provide("audio", service);

    // Built and removed pieces sound like what they're made of, from where they are.
    const built = ctx.events.channel(PiecesBuilt).reader();
    const last = { at: 0 };
    const heightAt = (x: number, z: number) =>
      ctx.use<(x: number, z: number) => number>("terrain.height")?.(x, z) ?? 0;
    const render = ctx.use<RenderService>("render");
    const forward = { x: 0, y: 0, z: -1 };
    const ambienceRecipes = {
      birds: soundPreset("amb-birds")?.make(0),
      night: soundPreset("amb-night")?.make(0),
      wind: soundPreset("amb-wind")?.make(0),
    };
    const frame = { count: 0 };
    ctx.addSystem({
      name: "sounds",
      phase: "render",
      order: 70,
      run: () => {
        let added = 0;
        let removed = 0;
        let material = "";
        let x = 0;
        let z = 0;
        for (let event = built.next(); event; event = built.next()) {
          added += event.added;
          removed += event.removed;
          if (event.added > 0 && event.material) material = event.material;
          x = event.x;
          z = event.z;
        }
        if (!engine.started) return;
        if (render) {
          const camera = render.camera;
          const d = camera.matrixWorld.elements;
          forward.x = -(d[8] ?? 0);
          forward.y = -(d[9] ?? 0);
          forward.z = -(d[10] ?? 1);
          engine.listen(
            [camera.position.x + render.origin.x, camera.position.y, camera.position.z + render.origin.z],
            [forward.x, forward.y, forward.z],
          );
        }
        // Ambience follows the time of day (birds by day, crickets at night), every half second.
        if (frame.count++ % 30 === 0) {
          const night = ctx.use<{ readonly night: number }>("sky")?.night ?? 0;
          const layers = [];
          if (ambienceRecipes.birds)
            layers.push({ name: "birds", recipe: ambienceRecipes.birds, weight: 1 - night });
          if (ambienceRecipes.night)
            layers.push({ name: "night", recipe: ambienceRecipes.night, weight: night });
          if (ambienceRecipes.wind) layers.push({ name: "wind", recipe: ambienceRecipes.wind, weight: 0.5 });
          engine.ambience(layers);
        }
        if (added + removed === 0) return;
        const now = performance.now();
        if (now - last.at < SOUND_GAP_MS) return;
        last.at = now;
        const at = [x, heightAt(x, z) + 1, z] as const;
        service.event(added >= removed ? (material ? `place:${material}` : "place") : "remove", at);
      },
    });

    const ui = ctx.use<UiRegistry>("ui");
    const removeOption = ui?.addOption({
      id: "audio.studio",
      workspace: "sound",
      label: "Sound Studio",
      icon: AudioLines,
      order: 46,
      body: () => (
        <SoundStudio
          play={(recipe) => {
            start();
            engine.play(recipe);
          }}
          sounds={() => settings.sounds as Readonly<Record<string, SavedSound>>}
          links={() => settings.links}
          save={(id, sound) =>
            ctx.commands.issue("config.set", {
              key: "audio.sounds",
              value: JSON.stringify({ ...settings.sounds, [id]: sound }),
            })
          }
          link={(event, id) => {
            const { [event]: _, ...rest } = settings.links;
            ctx.commands.issue("config.set", {
              key: "audio.links",
              value: JSON.stringify(id ? { ...rest, [event]: id } : rest),
            });
          }}
        />
      ),
    });

    return () => {
      removeOption?.();
      window.removeEventListener("pointerdown", start, { capture: true });
      built.close();
      engine.dispose();
    };
  },
});
