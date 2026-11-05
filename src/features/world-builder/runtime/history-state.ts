import { useSyncExternalStore } from "react";

export interface BrushStrokeHistoryEntry {
  readonly id: string;
  readonly kind: "stroke";
  readonly timestamp: number;
  readonly brush: string;
  readonly points: number;
  readonly action: "created" | "edited" | "removed";
}

export interface BrushSettingHistoryEntry {
  readonly id: string;
  readonly kind: "setting";
  readonly timestamp: number;
  readonly settingId: string;
  readonly value: unknown;
}

export type BrushHistoryEntry = BrushStrokeHistoryEntry | BrushSettingHistoryEntry;

interface HistoryState {
  readonly entries: readonly BrushHistoryEntry[];
  readonly cursor: number;
}

let sequence = 0;
let historyState: HistoryState = { entries: [], cursor: 0 };
const listeners = new Set<() => void>();
let actions: Array<{ undo(): void; redo(): void }> = [];

function notify() {
  listeners.forEach((listener) => listener());
}

function nextId(prefix: string): string {
  sequence += 1;
  return `${prefix}-${sequence}`;
}

function push(entry: BrushHistoryEntry, undo: () => void, redo: () => void): void {
  const entries = historyState.entries.slice(0, historyState.cursor);
  entries.push(entry);
  actions = actions.slice(0, historyState.cursor);
  actions.push({ undo, redo });
  historyState = {
    entries,
    cursor: entries.length,
  };
  notify();
}

export function addStrokeHistory(
  brush: string, points: number, undo: () => void, redo: () => void,
  action: BrushStrokeHistoryEntry["action"] = "created",
): void {
  push({
    id: nextId("stroke"),
    kind: "stroke",
    timestamp: Date.now(),
    brush,
    points,
    action,
  }, undo, redo);
}

export function addSettingHistory(settingId: string, value: unknown, undo: () => void, redo: () => void): void {
  push({
    id: nextId("setting"),
    kind: "setting",
    timestamp: Date.now(),
    settingId,
    value,
  }, undo, redo);
}

export function clearHistory(): void {
  historyState = { entries: [], cursor: 0 };
  actions = [];
  notify();
}

export function moveToHistoryStep(cursor: number): void {
  if (!Number.isInteger(cursor) || cursor < 0 || cursor > actions.length) throw new Error(`Invalid history step ${cursor}`);
  let current = historyState.cursor;
  while (current > cursor) {
    actions[current - 1]!.undo();
    current--;
  }
  while (current < cursor) {
    actions[current]!.redo();
    current++;
  }
  historyState = { ...historyState, cursor: current };
  notify();
}

export function undoHistory(): void {
  if (historyState.cursor > 0) moveToHistoryStep(historyState.cursor - 1);
}

export function redoHistory(): void {
  if (historyState.cursor < historyState.entries.length) moveToHistoryStep(historyState.cursor + 1);
}

export function getHistoryState(): HistoryState {
  return historyState;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHistoryState(): HistoryState {
  return useSyncExternalStore(subscribe, getHistoryState, getHistoryState);
}
