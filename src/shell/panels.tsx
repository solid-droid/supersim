import { readSection } from "@sq/sim-core";
import type { Tier } from "@sq/sim-schema";
import { humanize, SchemaForm } from "@sq/sim-ui";
import { useEffect, useReducer, useState } from "react";
import type { Running } from "../boot.ts";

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

/** Every undo step, newest first, with undo and redo. */
export function HistoryList({ running }: { readonly running: Running }) {
  useTicker(400);
  const { commands } = running.kernel;
  const steps = [...commands.history()].reverse();
  return (
    <>
      <div className="sim-history__actions">
        <button type="button" disabled={!commands.canUndo()} onClick={() => commands.undo()}>
          undo
        </button>
        <button type="button" disabled={!commands.canRedo()} onClick={() => commands.redo()}>
          redo
        </button>
      </div>
      {steps.length === 0 && <div className="sim-panel__sub">Nothing yet. Changes you make show up here.</div>}
      {steps.map((step, index) => (
        <div key={step.seq} className="sim-list__item">
          {describeStep(step.command, step.args)}
          {index === 0 && <small>latest</small>}
        </div>
      ))}
    </>
  );
}

function describeStep(command: string, args: unknown): string {
  if (command === "config.set") {
    const { key, value } = args as { key: string; value: string };
    return `${key.replace(".", " · ")} → ${value}`;
  }
  return command;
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
