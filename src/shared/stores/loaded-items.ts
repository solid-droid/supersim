import { useSyncExternalStore } from "react";
import type { FormObjectListItem } from "../form";

export interface LoadedItem extends FormObjectListItem {
  readonly name: string;
  readonly kind: string;
  readonly icon?: string;
  readonly path?: string;
  readonly pathType?: "relative" | "full" | "remote";
  readonly version?: string;
  readonly sourceKey?: string;
  readonly runtimeId?: string;
  readonly isFiller?: boolean;
  readonly error?: string;
}

type LoadedItemsListener = () => void;

let loadedItems: LoadedItem[] = [];
const listeners = new Set<LoadedItemsListener>();

function emitLoadedItemsChange() {
  listeners.forEach((listener) => listener());
}

export function getLoadedItems(): readonly LoadedItem[] {
  return loadedItems;
}

export function setLoadedItems(nextItems: readonly LoadedItem[]): readonly LoadedItem[] {
  loadedItems = [...nextItems];
  emitLoadedItemsChange();
  return loadedItems;
}

export function subscribeLoadedItems(listener: LoadedItemsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLoadedItems(): readonly LoadedItem[] {
  return useSyncExternalStore(subscribeLoadedItems, getLoadedItems, getLoadedItems);
}
