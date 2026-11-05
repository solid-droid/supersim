import type { FormValue } from "../../../shared/form/form";

export interface ActiveWorldBuilderTool {
  readonly id: string;
  readonly name: string;
  readonly path?: string;
  readonly kind?: string;
  readonly runtimeId?: string;
}

export interface WorldBuilderSceneState {
  readonly inspect: boolean;
  readonly activeTool: ActiveWorldBuilderTool | undefined;
  readonly tunables: Readonly<Record<string, FormValue>>;
}

let state: WorldBuilderSceneState = {
  inspect: false,
  activeTool: undefined,
  tunables: {},
};

const listeners = new Set<(next: WorldBuilderSceneState) => void>();

function notify() {
  listeners.forEach((listener) => listener(state));
}

export function getWorldBuilderSceneState(): WorldBuilderSceneState {
  return state;
}

export function subscribeWorldBuilderSceneState(listener: (next: WorldBuilderSceneState) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setWorldBuilderActiveTool(nextTool: ActiveWorldBuilderTool | undefined): void {
  const toolChanged =
    (state.activeTool?.id ?? "") !== (nextTool?.id ?? "") ||
    (state.activeTool?.path ?? "") !== (nextTool?.path ?? "") ||
    (state.activeTool?.runtimeId ?? "") !== (nextTool?.runtimeId ?? "") ||
    (state.activeTool?.name ?? "") !== (nextTool?.name ?? "");
  state = {
    ...state,
    activeTool: nextTool,
    tunables: toolChanged ? {} : state.tunables,
  };
  notify();
}

export function setWorldBuilderInspect(inspect: boolean): void {
  if (state.inspect === inspect) return;
  state = { ...state, inspect };
  notify();
}

export function setWorldBuilderTunables(nextTunables: Readonly<Record<string, FormValue>>): void {
  state = {
    ...state,
    tunables: nextTunables,
  };
  notify();
}

export function setWorldBuilderTunable(key: string, value: FormValue): void {
  state = {
    ...state,
    tunables: {
      ...state.tunables,
      [key]: value,
    },
  };
  notify();
}
