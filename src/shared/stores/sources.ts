import { useSyncExternalStore } from "react";
import type { FormObjectListItem } from "../form";

type SourceListener = () => void;

export type SourcePathType = "local" | "remote";

export interface SourceEntry extends FormObjectListItem {
  readonly name: string;
  readonly path: string;
  readonly pathType: SourcePathType;
  readonly catalogVersion?: string;
}

let sourceList: SourceEntry[] = [];
const listeners = new Set<SourceListener>();

function emitSourceChange() {
  listeners.forEach((listener) => listener());
}

export function getSources(): readonly SourceEntry[] {
  return sourceList;
}

export function setSources(nextSources: readonly SourceEntry[]) {
  sourceList = [...nextSources];
  emitSourceChange();
}

export function addSource(source: SourceEntry): readonly SourceEntry[] {
  if (source.path.trim().length === 0) return sourceList;
  sourceList = [...sourceList, source];
  emitSourceChange();
  return sourceList;
}

export function removeSourceAt(index: number): readonly SourceEntry[] {
  if (index < 0 || index >= sourceList.length) return sourceList;
  sourceList = sourceList.filter((_, sourceIndex) => sourceIndex !== index);
  emitSourceChange();
  return sourceList;
}

export function subscribeSources(listener: SourceListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSources(): readonly SourceEntry[] {
  return useSyncExternalStore(subscribeSources, getSources, getSources);
}
