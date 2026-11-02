import { s } from "@sq/sim-schema";
import { SchemaForm } from "@sq/sim-ui";
import { useState } from "react";
import { EVENTS, type SavedSound, SOUND_PRESETS } from "./sounds.ts";
import { mutateRecipe } from "./synth/presets.ts";
import type { SynthLayer, SynthRecipe } from "./synth/types.ts";

/** The knobs the studio shows for a recipe's first layer (sfxr-style). */
const LayerKnobs = s.struct({
  wave: s.enumOf(["square", "saw", "sine", "triangle", "noise", "white", "pink", "brown"], "square"),
  freq: s.float(440, { min: 20, max: 4000, unit: "Hz" }),
  attack: s.float(0, { min: 0, max: 1, unit: "s" }),
  sustain: s.float(0.1, { min: 0, max: 2, unit: "s" }),
  decay: s.float(0.2, { min: 0.005, max: 3, unit: "s" }),
  slide: s.float(0, { min: -8, max: 8 }),
  lowpass: s.float(8000, { min: 100, max: 20000, unit: "Hz" }),
});

/** Kept while the panel is closed. */
const kept: { recipe: SynthRecipe | undefined; name: string } = { recipe: undefined, name: "" };

/**
 * The Sound Studio v1 (plan P4.9): start from a preset, roll variations, tune the main knobs, preview, save it to
 * the project and link it to an event (e.g. placing stone). Saved sounds live in project settings.
 */
export function SoundStudio(props: {
  play(recipe: SynthRecipe): void;
  sounds(): Readonly<Record<string, SavedSound>>;
  links(): Readonly<Record<string, string>>;
  save(id: string, sound: SavedSound): void;
  link(event: string, id: string | undefined): void;
}) {
  const [recipe, setRecipe] = useState<SynthRecipe | undefined>(kept.recipe);
  const [name, setName] = useState(kept.name);
  const [, setTick] = useState(0);
  const use = (next: SynthRecipe) => {
    kept.recipe = next;
    setRecipe(next);
    props.play(next);
  };
  const layer = recipe?.layers[0];
  const saved = props.sounds();
  const links = props.links();

  return (
    <>
      <div className="sim-panel__sub">start from</div>
      <select
        aria-label="preset"
        onChange={(e) => {
          const preset = SOUND_PRESETS.find((p) => p.id === e.target.value);
          if (preset) use(preset.make(0));
        }}
        defaultValue=""
      >
        <option value="" disabled>
          pick a preset…
        </option>
        {SOUND_PRESETS.filter((p) => p.category !== "music").map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.category}
          </option>
        ))}
      </select>
      {recipe && layer && (
        <>
          <div className="sim-history__actions">
            <button type="button" onClick={() => props.play(recipe)}>
              ▶ play
            </button>
            <button
              type="button"
              onClick={() => use(mutateRecipe(recipe, Math.floor(Math.random() * 1e6), 0.25))}
            >
              🎲 vary
            </button>
          </div>
          <SchemaForm
            schema={LayerKnobs}
            value={{ ...LayerKnobs.default(), ...layer }}
            onChange={(key, value) => {
              const next: SynthLayer = { ...layer, [key]: value } as SynthLayer;
              use({ ...recipe, layers: [next, ...recipe.layers.slice(1)] });
            }}
          />
          <div className="files__row">
            <input
              type="text"
              aria-label="sound name"
              placeholder="name it…"
              value={name}
              onChange={(e) => {
                kept.name = e.target.value;
                setName(e.target.value);
              }}
            />
            <button
              type="button"
              disabled={!name.trim()}
              onClick={() => {
                const id = name
                  .trim()
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, "-");
                props.save(id, { name: name.trim(), recipe });
                setTick((n) => n + 1);
              }}
            >
              save
            </button>
          </div>
        </>
      )}
      <div className="sim-panel__sub">what plays when</div>
      {EVENTS.map((event) => (
        <div key={event} className="sim-form__row">
          <span className="sim-form__label">{event.replace(":", " ")}</span>
          <select
            aria-label={`sound for ${event}`}
            value={links[event] ?? ""}
            onChange={(e) => {
              props.link(event, e.target.value || undefined);
              setTick((n) => n + 1);
            }}
          >
            <option value="">default</option>
            {Object.entries(saved).map(([id, sound]) => (
              <option key={id} value={id}>
                {sound.name}
              </option>
            ))}
          </select>
        </div>
      ))}
    </>
  );
}
