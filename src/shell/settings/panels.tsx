import { readSection } from "@sim/core";
import type { Tier } from "@sim/schema";
import { humanize, SchemaForm } from "@sim/ui";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useReducer, useState } from "react";
import type { Running } from "../../boot.ts";

/** Re-renders when any of the given plugins' settings change. */
function useSettingsVersion(running: Running, ids: readonly string[]): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const key = ids.join(",");
  useEffect(() => {
    const stops = key.split(",").map((id) => running.kernel.active.watch(id, bump));
    return () => {
      for (const stop of stops) stop();
    };
  }, [running, key]);
}

/**
 * Settings forms for running plugins, generated from their schemas. Every change is a `config.set` command, so
 * it shows in history and undoes; moving one slider merges into a single undo step.
 */
export function SettingsForms({
  running,
  ids,
}: {
  readonly running: Running;
  readonly ids?: readonly string[];
}) {
  const { kernel } = running;
  const sections = kernel.plugins.settingsSchemas().filter((entry) => !ids || ids.includes(entry.id));
  useSettingsVersion(
    running,
    sections.map((entry) => entry.id),
  );
  return (
    <>
      {sections.map(({ id, schema }) => (
        <div key={id}>
          {sections.length > 1 && <div className="sim-panel__sub">{humanize(id)}</div>}
          <SchemaForm
            schema={schema}
            value={readSection(kernel.active, id, schema).value}
            onChange={(key, value) =>
              kernel.commands.issue(
                "config.set",
                { key: `${id}.${key}`, value: JSON.stringify(value) },
                { group: `settings:${id}.${key}` },
              )
            }
          />
        </div>
      ))}
    </>
  );
}

/** Re-renders on an interval while open (the command journal has no change events yet). */
function useTicker(ms: number): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(bump, ms);
    return () => clearInterval(timer);
  }, [ms]);
}

function describeStep(command: string, args: unknown): string {
  if (command === "config.set") {
    const { key, value } = args as { key: string; value: string };
    return `${key.replace(".", " · ")} → ${value}`;
  }
  return command;
}

/** Determines if a command step belongs to or was issued by the given tool */
function matchesTool(step: { command: string; args: unknown }, toolId: string | undefined): boolean {
  if (!toolId) return true;
  const toolLower = toolId.toLowerCase();
  const rawText = `${step.command} ${JSON.stringify(step.args ?? {})}`.toLowerCase();

  // 1. Direct match with tool ID
  if (rawText.includes(toolLower)) return true;

  // 2. Extract base tool identifier (e.g. "gm.shape.box" -> "box", "build.wall@stone" -> "wall", "stone")
  const segments = toolLower.split(/[._\-@]/).filter(Boolean);
  const baseName = segments[segments.length - 1];
  const familyName = segments[1] ?? baseName;

  if (baseName && baseName.length >= 3 && rawText.includes(baseName)) {
    return true;
  }
  if (familyName && familyName.length >= 3 && rawText.includes(familyName)) {
    return true;
  }

  // 3. Inspect actions
  if (toolLower.includes("inspect")) {
    if (
      step.command.startsWith("gm.set") ||
      step.command === "gm.rename" ||
      step.command === "build.setParams" ||
      step.command.includes("inspect") ||
      rawText.includes("inspect")
    ) {
      return true;
    }
  }

  // 4. Erase actions
  if (toolLower.includes("erase")) {
    if (
      step.command === "gm.delete" ||
      step.command === "build.removeStroke" ||
      rawText.includes("erase") ||
      rawText.includes("delete")
    ) {
      return true;
    }
  }

  // 5. Build/Stroke brush actions
  if (step.command.startsWith("build.")) {
    const args = step.args as {
      family?: string;
      preset?: string;
      strokes?: { family?: string; variant?: string }[];
    } | undefined;

    if (
      args?.family &&
      (args.family === toolId || args.family === familyName || args.family === baseName)
    ) {
      return true;
    }
    if (
      args?.preset &&
      (args.preset === toolId || args.preset === familyName || args.preset === baseName)
    ) {
      return true;
    }
    if (
      args?.strokes?.some(
        (s) =>
          s.family === toolId ||
          s.family === familyName ||
          s.family === baseName ||
          s.variant === toolId ||
          s.variant === baseName,
      )
    ) {
      return true;
    }
    // Any build stroke command if active tool is a build tool
    if (toolLower.startsWith("build.") || toolLower.includes("brush") || toolLower.includes("wall")) {
      return true;
    }
  }

  // 6. GM spawn actions
  if (step.command === "gm.spawn") {
    const args = step.args as { entities?: { kind?: string }[] } | undefined;
    if (args?.entities?.some((e) => e.kind && (e.kind === baseName || toolLower.includes(e.kind)))) {
      return true;
    }
  }

  return false;
}

/** Every undo step, newest first, with undo/redo and tool-level vs global history tabs. */
export function HistoryList({
  running,
  activeTool,
}: {
  readonly running: Running;
  readonly activeTool?: string | undefined;
}) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => running.ui.subscribe(bump), [running]);
  useTicker(400);

  const currentTool = activeTool ?? running.ui.activeTool;
  const [tab, setTab] = useState<"tool" | "global">(() => (currentTool ? "tool" : "global"));

  useEffect(() => {
    if (currentTool) setTab("tool");
    else setTab("global");
  }, [currentTool]);

  const { commands } = running.kernel;
  const allSteps = [...commands.history()].reverse();

  const toolSteps = currentTool
    ? allSteps.filter((step) => matchesTool(step, currentTool))
    : allSteps;

  const steps = tab === "tool" && currentTool ? toolSteps : allSteps;

  return (
    <>
      <div className="sim-history__actions">
        <button type="button" disabled={!commands.canUndo()} onClick={() => commands.undo()}>
          undo
        </button>
        <button type="button" disabled={!commands.canRedo()} onClick={() => commands.redo()}>
          redo
        </button>
        {currentTool && (
          <span style={{ marginLeft: "auto", display: "inline-flex", gap: "4px" }}>
            <button
              type="button"
              aria-pressed={tab === "tool"}
              onClick={() => setTab("tool")}
            >
              Tool
            </button>
            <button
              type="button"
              aria-pressed={tab === "global"}
              onClick={() => setTab("global")}
            >
              Global
            </button>
          </span>
        )}
      </div>
      {steps.length === 0 && (
        <div className="sim-panel__sub">
          {tab === "tool" && currentTool
            ? `No actions recorded yet for ${currentTool}.`
            : "Nothing yet. Changes you make show up here."}
        </div>
      )}
      {steps.map((step, index) => (
        <div key={step.seq} className="sim-list__item">
          {describeStep(step.command, step.args)}
          {index === 0 && <small>latest</small>}
        </div>
      ))}
    </>
  );
}

const TIERS: readonly Tier[] = ["low", "medium", "high"];

/** Quality tier for this device: switches at once and is remembered (device storage, not project files). */
export function QualityChoice({ running }: { readonly running: Running }) {
  const [tier, setTier] = useState(running.kernel.tier);
  const choose = (next: Tier) => {
    running.kernel.setTier(next);
    running.kernel.platform.storage.set("tier", next);
    setTier(next);
  };
  return (
    <>
      <div className="sim-history__actions">
        {TIERS.map((option) => (
          <button key={option} type="button" aria-pressed={option === tier} onClick={() => choose(option)}>
            {option}
          </button>
        ))}
      </div>
      <div className="sim-panel__sub">
        Each plugin's settings say what each tier means (render scale, antialiasing, …). Your own settings
        still win.
      </div>
    </>
  );
}

/** Whether the app runs inside the desktop shell (Tauri), which can choose the graphics chip. */
export const inDesktopApp = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface Chip {
  readonly id: string;
  readonly name: string;
  readonly memory_mb: number;
  readonly software: boolean;
}

interface GraphicsInfo {
  readonly choice: string;
  readonly chips: readonly Chip[];
  readonly args: string;
}

const size = (mb: number) =>
  mb >= 1024 ? `${Math.round(mb / 1024)} GB` : mb > 0 ? `${mb} MB` : "shared memory";

/**
 * Settings > Graphics chip (desktop app only): every chip on this machine, the one drawing now, and the choice for
 * the next start. A web page can't pick the chip on Windows; the app's shell starts the web view on it instead.
 */
export function GraphicsPanel({ running }: { readonly running: Running }) {
  const [info, setInfo] = useState<GraphicsInfo>();
  const [picked, setPicked] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    invoke<GraphicsInfo>("graphics_info")
      .then((found) => {
        setInfo(found);
        setPicked(found.choice);
      })
      .catch((error: unknown) => setProblem(String(error)));
  }, []);
  const drawing = running.use<{ adapter: string }>("render")?.adapter || "starting…";
  if (problem) return <div className="files__card files__card--problem">{problem}</div>;
  if (!info) return <div className="files__note">Looking for graphics chips…</div>;

  // Chips come fastest first (most video memory); the web view can only be told "fast" or "power-saving".
  const real = info.chips.filter((chip) => !chip.software);
  const fast = real[0];
  const saver = real.length > 1 ? real[real.length - 1] : undefined;
  const named = (chip: Chip | undefined, fallback: string) =>
    chip ? `${chip.name} · ${size(chip.memory_mb)}` : fallback;
  const options = [
    { id: "best", label: "Best", note: named(fast, "the fast chip") },
    { id: "battery saver", label: "Battery saver", note: named(saver, "the power-saving chip") },
  ];
  const as = (choice: string) => (choice === "battery saver" ? "battery saver" : "best");
  const changed = as(picked) !== as(info.choice);
  return (
    <>
      <div className="files__note">Drawing on: {drawing}</div>
      {options.map((option) => (
        <label key={option.id} className="sim-list__item graphics__option">
          <input
            type="radio"
            name="graphics-chip"
            checked={as(picked) === option.id}
            onChange={() => setPicked(option.id)}
          />
          <span>{option.label}</span>
          <small>{option.note}</small>
        </label>
      ))}
      <div className="sim-history__actions">
        <button
          type="button"
          disabled={!changed}
          onClick={() =>
            void invoke("set_graphics", { chip: picked })
              .then(() => invoke("restart_app"))
              .catch((error: unknown) => setProblem(String(error)))
          }
        >
          save and restart
        </button>
      </div>
      <div className="files__note">
        The chip is chosen when the app starts, so changing it restarts SuperSim. If Windows Settings pins
        this app to a chip, Windows wins.
      </div>
    </>
  );
}
