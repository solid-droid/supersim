import { err, ok, type Result } from "@sq/sim-core";
import type { Family, Preset } from "./index.ts";

/** Where copied presets live: the project settings (saved with settings.jsonc, changed through `config.set`). */
export const PRESETS_KEY = "build.presets";

export interface StoredPreset {
  readonly family: string;
  readonly label: string;
  readonly values: Readonly<Record<string, unknown>>;
}

export interface PresetsOptions {
  family(id: string): Family | undefined;
  /** The copied presets, by id. */
  read(): Readonly<Record<string, StoredPreset>>;
  /** Replaces the copied presets (as one undoable settings change). */
  write(next: Readonly<Record<string, StoredPreset>>): Result<void, string>;
}

const slug = (label: string) =>
  label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "copy";

/**
 * Presets (variants) of families: the family's own are read-only references; copies made from them live in the
 * project and can be tuned. A stroke's params are its family's defaults, then its preset's values, then its own.
 */
export function createPresets(options: PresetsOptions) {
  const builtIns = (family: Family): Preset[] =>
    (family.presets ?? []).map((preset) => ({ ...preset, family: family.id, builtIn: true }));

  const list = (familyId: string): Preset[] => {
    const family = options.family(familyId);
    if (!family) return [];
    const copies = Object.entries(options.read())
      .filter(([, stored]) => stored.family === familyId)
      .map(([id, stored]) => ({ id, ...stored }));
    return [...builtIns(family), ...copies];
  };

  const find = (familyId: string, id: string) => list(familyId).find((preset) => preset.id === id);

  return {
    list,
    find,

    /** Tunable values for a family's preset: the family defaults with the preset's values on top. */
    values(familyId: string, presetId: string): Record<string, unknown> {
      const family = options.family(familyId);
      const defaults = (family?.tunables?.default() ?? {}) as Record<string, unknown>;
      return { ...defaults, ...(find(familyId, presetId)?.values ?? {}) };
    },

    /** Copies a preset under a new name; returns the copy's id. */
    copy(familyId: string, fromId: string, label: string): Result<string, string> {
      const from = find(familyId, fromId);
      if (!from) return err(`no preset ${fromId} for ${familyId}`);
      const stored = options.read();
      const base = `${familyId}-${slug(label)}`;
      let id = base;
      for (let n = 2; stored[id] || find(familyId, id); n++) id = `${base}-${n}`;
      const written = options.write({
        ...stored,
        [id]: {
          family: familyId,
          label: label.trim() || `${from.label} copy`,
          values: this.values(familyId, fromId),
        },
      });
      return written.ok ? ok(id) : written;
    },

    /** Changes one tunable of a copied preset (built-ins are read-only: copy them first). */
    set(familyId: string, id: string, key: string, value: unknown): Result<void, string> {
      const stored = options.read();
      const preset = stored[id];
      if (!preset || preset.family !== familyId)
        return err(`${id} is a built-in preset: make a copy to change it`);
      return options.write({ ...stored, [id]: { ...preset, values: { ...preset.values, [key]: value } } });
    },

    remove(id: string): Result<void, string> {
      const { [id]: gone, ...rest } = options.read();
      return gone ? options.write(rest) : err(`no copied preset ${id}`);
    },
  };
}

export type Presets = ReturnType<typeof createPresets>;
