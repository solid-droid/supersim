import { useSyncExternalStore } from "react";
import type { Point, StrokeView } from "@sim/brush-kit";
import { addSettingHistory, addStrokeHistory } from "./history-state";
import { getBrushProfile } from "./public-brush-runtime";

interface StrokeState {
  readonly strokes: readonly StrokeView[];
  readonly selectedUids: readonly string[];
  readonly revision: number;
}

let state: StrokeState = { strokes: [], selectedUids: [], revision: 0 };
const listeners = new Set<() => void>();

export const getStrokeState = () => state;
export function subscribeStrokeState(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useStrokeState(): StrokeState {
  return useSyncExternalStore(subscribeStrokeState, getStrokeState, getStrokeState);
}
function notify() {
  listeners.forEach((listener) => listener());
}
const historyFamily = (family: string) => getBrushProfile(family)?.family ?? family;
function replace(strokes: readonly StrokeView[]) {
  state = {
    ...state,
    strokes,
    selectedUids: state.selectedUids.filter((uid) => strokes.some((stroke) => stroke.uid === uid)),
    revision: state.revision + 1,
  };
  notify();
}
export function selectStrokes(uids: readonly string[]) {
  const next = [...new Set(uids)].filter((uid) => state.strokes.some((stroke) => stroke.uid === uid));
  if (next.length === state.selectedUids.length && next.every((uid, index) => uid === state.selectedUids[index])) return;
  state = { ...state, selectedUids: next };
  notify();
}
export function minimumStrokePoints(shape: StrokeView["shape"]): number {
  return shape === "point" ? 1 : shape === "area" ? 3 : 2;
}
export function addStroke(stroke: StrokeView) {
  if (state.strokes.some((existing) => existing.uid === stroke.uid)) throw new Error(`Duplicate stroke ${stroke.uid}`);
  if (stroke.points.length < minimumStrokePoints(stroke.shape)) throw new Error(`Not enough points for ${stroke.shape} stroke`);
  const before = state.strokes;
  replace([...before, stroke]);
  const after = state.strokes;
  addStrokeHistory(historyFamily(stroke.family), stroke.points.length, () => replace(before), () => replace(after));
}
export function setStrokeParams(uid: string, params: Readonly<Record<string, unknown>>) {
  const stroke = state.strokes.find((candidate) => candidate.uid === uid);
  if (!stroke) throw new Error(`No stroke ${uid}`);
  const changes = Object.entries(params).filter(([key, value]) => !Object.is(stroke.params[key], value));
  if (changes.length === 0) return;
  const before = state.strokes;
  const next = { ...stroke.params };
  changes.forEach(([key, value]) => {
    if (value === null) delete next[key];
    else next[key] = value;
  });
  replace(before.map((candidate) => candidate.uid === uid ? { ...candidate, params: next } : candidate));
  const after = state.strokes;
  addSettingHistory(`${historyFamily(stroke.family)}.${changes.map(([key]) => key).join(", ")}`, params,
    () => replace(before), () => replace(after));
}
export function beginPointEdit(uid: string, index: number) {
  const stroke = state.strokes.find((candidate) => candidate.uid === uid);
  if (!stroke || !stroke.points[index]) throw new Error(`No point ${index} in stroke ${uid}`);
  const before = state.strokes;
  let changed = false;
  return {
    move(point: Point) {
      const current = state.strokes.find((candidate) => candidate.uid === uid);
      if (!current) throw new Error(`No stroke ${uid}`);
      const old = current.points[index];
      if (old && old.every((value, axis) => value === point[axis])) return;
      changed = true;
      replace(state.strokes.map((candidate) => candidate.uid === uid
        ? { ...candidate, points: candidate.points.map((value, i) => i === index ? point : value) }
        : candidate));
    },
    finish(cancel = false) {
      if (!changed) return;
      if (cancel) replace(before);
      else {
        const after = state.strokes;
        addStrokeHistory(historyFamily(stroke.family), stroke.points.length, () => replace(before), () => replace(after), "edited");
      }
      changed = false;
    },
  };
}
export function removeSelectedStrokes() {
  const removed = state.strokes.filter((stroke) => state.selectedUids.includes(stroke.uid));
  if (removed.length === 0) return;
  const before = state.strokes;
  replace(before.filter((stroke) => !state.selectedUids.includes(stroke.uid)));
  const after = state.strokes;
  addStrokeHistory(removed.map((stroke) => historyFamily(stroke.family)).join(", "), 0, () => replace(before), () => replace(after), "removed");
}
