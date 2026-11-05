import { useLayoutEffect, useRef } from "react";
import type { FormCallbackMap, FormTemplateMap, FormValue } from "../../../../shared/form/form";
import type { ViewConfig, ViewSettingButton, ViewValues } from "../types";
import { moveToHistoryStep, redoHistory, undoHistory, useHistoryState } from "../../runtime/history-state";
import configJson from "./config.json";
import { normalizeSettingButtons, type ViewModuleConfig } from "../types";

export interface HistoryViewProps {
  readonly values: ViewValues;
  readonly callbacks?: FormCallbackMap;
  readonly templates?: FormTemplateMap;
  onChange(id: string, value: FormValue): void;
}

const viewConfig = configJson as ViewModuleConfig;

export function getHistoryPopoverConfig(): ViewConfig {
  return viewConfig.popover;
}

export function getHistorySettingsButtons(): readonly ViewSettingButton[] {
  return normalizeSettingButtons(viewConfig.settingsButtons);
}

function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function HistoryView(_props: HistoryViewProps) {
  const { entries, cursor } = useHistoryState();
  const gridRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    const row = grid?.querySelector<HTMLTableRowElement>('tr[aria-current="step"]');
    if (!grid || !row) return;
    const viewport = grid.getBoundingClientRect();
    const headerHeight = grid.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const current = row.getBoundingClientRect();
    if (current.top < viewport.top + headerHeight) {
      grid.scrollTop -= viewport.top + headerHeight - current.top;
    } else if (current.bottom > viewport.bottom) {
      grid.scrollTop += current.bottom - viewport.bottom;
    }
  }, [cursor, entries.length]);

  return (
    <div className="world-builder-history">
      <div className="world-builder-history__header">
        <strong>Brush History</strong>
        <div>
          <button type="button" className="world-builder-history__clear" disabled={cursor === 0} onClick={undoHistory}>Undo</button>
          <button type="button" className="world-builder-history__clear" disabled={cursor === entries.length} onClick={redoHistory}>Redo</button>
        </div>
      </div>
      {entries.length === 0 ? (
        <div className="world-builder-history__empty">No brush strokes or setting updates yet.</div>
      ) : (
        <div className="world-builder-history__grid-scroll" ref={gridRef}>
          <table className="world-builder-history__grid">
            <thead><tr><th>Step</th><th>Change</th><th>Time</th></tr></thead>
            <tbody>
              <tr aria-current={cursor === 0 ? "step" : undefined}>
                <td>0</td><td><button type="button" onClick={() => moveToHistoryStep(0)}>Initial state</button></td><td>-</td>
              </tr>
              {entries.map((entry, index) => (
                <tr key={entry.id} aria-current={cursor === index + 1 ? "step" : undefined} data-undone={index >= cursor}>
                  <td>{index + 1}</td>
                  <td>
                    <button type="button" onClick={() => moveToHistoryStep(index + 1)} aria-label={`Go to history step ${index + 1}`}
                      title={entry.kind === "setting" ? formatValue(entry.value) : `${entry.points} points`}>
                      {entry.kind === "stroke" ? `${entry.brush} - ${entry.action}` : entry.settingId}
                      <span className="world-builder-history__detail">
                        {entry.kind === "stroke" ? `${entry.points} points` : formatValue(entry.value)}
                      </span>
                    </button>
                  </td>
                  <td>{new Date(entry.timestamp).toLocaleTimeString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
