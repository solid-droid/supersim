import { definePlugin, type Eid } from "@sq/sim-core";
import type { CameraService } from "@sq/sim-plugin-camera";
import type { RenderService, ViewHost } from "@sq/sim-plugin-render";
import { s } from "@sq/sim-schema";
import type { UiRegistry } from "@sq/sim-ui";
import { Fence, Hammer } from "lucide-react";
import { brushSettings } from "./brush-settings.tsx";
import { BUILD_COMMANDS } from "./commands.ts";
import { createDrawing } from "./drawing.ts";
import { type BuildService, type Family, type Filler, Piece, Stroke } from "./index.ts";
import { BuildPanel } from "./panel.tsx";
import { withPerformance } from "./performance.ts";
import { createPresets, PRESETS_KEY, type StoredPreset } from "./presets.ts";
import { createRebuilder } from "./rebuild.ts";
import { createSpatialIndex } from "./spatial.ts";

const BuildSettings = s.struct({
  /** Milliseconds per frame spent regenerating pieces; big edits finish over a few frames. */
  rebuildBudgetMs: s.float(3, { min: 0.5, max: 16, unit: "ms" }),
  /** Grid that drawn points snap to (m); 0 turns it off. Hold Alt to draw freely. */
  snap: s.float(0.5, { min: 0, max: 4, unit: "m" }),
  /** Presets copied in the Work Bench: id → family, label and tuned values. */
  presets: s.record(s.json({})),
});

/** A family's tool draws with its first preset; each copied preset gets a tool of its own. */
export const toolIdOf = (family: string, preset?: string) =>
  preset ? `build.${family}@${preset}` : `build.${family}`;

export const buildModule = definePlugin({
  settings: BuildSettings,
  components: [Stroke, Piece],
  commands: BUILD_COMMANDS,
  setup(ctx) {
    const settings = ctx.liveSettings();
    const families = new Map<string, Family>();
    const adjusters = new Set<Parameters<BuildService["addAdjuster"]>[0]>();
    const fillers = new Map<string, Filler>();
    const spatial = createSpatialIndex();
    const presets = createPresets({
      family: (id) => families.get(id),
      // Read from the config itself, not live settings: several edits in one frame must each see the last.
      read: () => (ctx.config.world.get(PRESETS_KEY) ?? {}) as Readonly<Record<string, StoredPreset>>,
      write: (next) => ctx.commands.issue("config.set", { key: PRESETS_KEY, value: JSON.stringify(next) }),
    });
    // Looked up on use: the terrain plugin starts after this one (it adds its brushes as families here).
    const height: { at: ((x: number, z: number) => number) | undefined } = { at: undefined };
    const heightAt = (x: number, z: number) => {
      height.at ??= ctx.use<(x: number, z: number) => number>("terrain.height");
      return height.at ? height.at(x, z) : 0;
    };
    const rebuilder = createRebuilder({
      world: ctx.world,
      events: ctx.events,
      spatial,
      family: (id) => families.get(id),
      filler: (type) => fillers.get(type),
      heightAt,
      adjust(uid, family, params) {
        const changes: Record<string, unknown> = {};
        for (const adjuster of adjusters) Object.assign(changes, adjuster(uid, family, params));
        return changes;
      },
      paramsOf: (family, preset) =>
        presets.values(family, preset || (families.get(family)?.presets?.[0]?.id ?? "")),
      budgetMs: () => settings.rebuildBudgetMs,
    });
    ctx.addSystem({ name: "rebuild", phase: "input", order: 900, run: () => rebuilder.step() });

    // Drawing and handles exist only where there is a screen and the builder tools (the game master build).
    const ui = ctx.build === "gm" ? ctx.use<UiRegistry>("ui") : undefined;
    const render = ctx.use<RenderService>("render");
    const host = ctx.use<ViewHost>("host.view");
    const tools = new Map<string, { family: string; preset: string; remove: () => void }>();
    /** Height and colour picked in the dock for the next strokes of each family (this session only). */
    const nextParams = new Map<string, Readonly<Record<string, unknown>>>();
    const drawing =
      ui && render && host
        ? createDrawing({
            world: ctx.world,
            events: ctx.events,
            commands: ctx.commands,
            render,
            canvas: host.canvas,
            camera: ctx.use<CameraService>("camera"),
            ui,
            random: ctx.random,
            pick(tool) {
              const found = tool ? tools.get(tool) : undefined;
              const family = found && families.get(found.family);
              return family ? { family, preset: found.preset } : undefined;
            },
            snap: () => settings.snap,
            nextParams: (family) => nextParams.get(family) ?? {},
            heightAt,
          })
        : undefined;
    if (drawing) ctx.addSystem({ name: "handles", phase: "render", order: 850, run: () => drawing.sync() });

    /** One tool per family (its first preset) and per copied preset. */
    const syncTools = () => {
      if (!ui) return;
      const wanted = new Map<string, { family: Family; preset: string; label: string }>();
      for (const family of families.values()) {
        wanted.set(toolIdOf(family.id), {
          family,
          preset: family.presets?.[0]?.id ?? "",
          label: family.label,
        });
        for (const preset of presets.list(family.id).filter((p) => !p.builtIn))
          wanted.set(toolIdOf(family.id, preset.id), { family, preset: preset.id, label: preset.label });
      }
      for (const [id, tool] of tools) {
        if (wanted.has(id)) continue;
        tool.remove();
        tools.delete(id);
      }
      for (const [id, { family, preset, label }] of wanted) {
        if (tools.has(id)) continue;
        const remove = ui.addTool({
          id,
          label,
          icon: family.icon ?? Fence,
          group: family.group ?? "structure",
          favourite: !id.includes("@"),
        });
        tools.set(id, { family: family.id, preset, remove });
      }
    };

    // Tuning a preset rebuilds what uses it, live; copies appear in the toolbox.
    const stopPresets = ctx.config.world.watch(PRESETS_KEY, () => {
      rebuilder.invalidate();
      syncTools();
    });

    const familyListeners = new Set<() => void>();
    const familiesChanged = () => {
      rebuilder.invalidate();
      syncTools();
      for (const listener of familyListeners) listener();
    };
    const service: BuildService = {
      preview: (strokes) => rebuilder.preview(strokes),
      nextParams: (family) => nextParams.get(family) ?? {},
      setNextParams(family, params) {
        nextParams.set(family, { ...nextParams.get(family), ...params });
      },
      toolFamily(tool) {
        const found = tools.get(tool);
        return found && { family: found.family, preset: found.preset };
      },
      addFamily(given) {
        // Every brush gets the performance settings (detail, shadows) on top of its own.
        const family = withPerformance(given);
        families.set(family.id, family);
        familiesChanged();
        return () => {
          // A newer version of the family (a reloaded brush file) may have replaced this one.
          if (families.get(family.id) !== family) return;
          families.delete(family.id);
          familiesChanged();
        };
      },
      subscribeFamilies(listener) {
        familyListeners.add(listener);
        return () => familyListeners.delete(listener);
      },
      addFiller(filler) {
        fillers.set(filler.type, filler);
        rebuilder.invalidate();
        return () => {
          if (fillers.get(filler.type) === filler) fillers.delete(filler.type);
          rebuilder.invalidate();
        };
      },
      family: (id) => families.get(id),
      families: () => [...families.values()],
      presets: presets.list,
      copyPreset: (family, from, label) => presets.copy(family, from, label),
      setPresetValue: presets.set,
      removePreset: presets.remove,
      presetValues: presets.values,
      spatial,
      pending: rebuilder.pending,
      touch: rebuilder.touch,
      addAdjuster(adjust) {
        adjusters.add(adjust);
        rebuilder.invalidate();
        return () => {
          adjusters.delete(adjust);
          rebuilder.invalidate();
        };
      },
      refresh(uids) {
        for (const uid of uids) {
          const eid = ctx.world.eidOf(uid);
          if (eid === undefined || !ctx.world.has(eid, Stroke)) continue;
          // A new revision makes the scheduler regenerate it (and its neighbours) on the next frame.
          ctx.world.set(eid, Stroke, { revision: (ctx.world.store(Stroke).revision[eid] ?? 0) + 1 });
        }
      },
    };
    ctx.provide("build", service);

    // The brush part of "tool settings" (the selection belongs to the game master tools, looked up when shown).
    const brushDeps = ui && {
      world: ctx.world,
      commands: ctx.commands,
      service,
      activeTool: () => ui.activeTool,
      selected: () => ctx.use<{ get(): readonly Eid[] }>("selection")?.get() ?? [],
    };
    const removeSections = (["tool", "colour", "utilities"] as const).map((panel) =>
      brushDeps
        ? ui.addSection({
            id: `build.brush.${panel}`,
            panel,
            order: 20,
            body: () => brushSettings(brushDeps, panel),
          })
        : () => undefined,
    );
    const removeOption = ui?.addOption({
      id: "build.strokes",
      label: "Build",
      icon: Hammer,
      order: 10,
      body: () => <BuildPanel world={ctx.world} commands={ctx.commands} service={service} />,
    });

    return () => {
      stopPresets();
      removeOption?.();
      for (const remove of removeSections) remove();
      for (const tool of tools.values()) tool.remove();
      drawing?.dispose();
    };
  },
});
