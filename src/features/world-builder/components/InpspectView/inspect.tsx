import type { FormCallbackMap, FormTemplateMap, FormValue } from "../../../../shared/form/form";
import type { ViewConfig, ViewSettingButton, ViewValues } from "../types";
import { useHistoryState } from "../../runtime/history-state";
import { getWorldBuilderSceneState, subscribeWorldBuilderSceneState } from "../../runtime/scene-state";
import { useSyncExternalStore } from "react";

export interface InspectViewProps {
  readonly values: ViewValues;
  readonly callbacks?: FormCallbackMap;
  readonly templates?: FormTemplateMap;
  onChange(id: string, value: FormValue): void;
}

export function getInspectPopoverConfig(): ViewConfig {
  return {
    title: "Inspect",
    maxHeight: "min(70vh, calc(100% - 100px))",
    settings: [],
  };
}

export function getInspectSettingsButtons(): readonly ViewSettingButton[] {
  return [];
}

function useSceneStateSnapshot() {
  return useSyncExternalStore(subscribeWorldBuilderSceneState, getWorldBuilderSceneState, getWorldBuilderSceneState);
}

export function InspectView(_props: InspectViewProps) {
  const sceneState = useSceneStateSnapshot();
  const { entries } = useHistoryState();
  const latestStroke = [...entries].reverse().find((entry) => entry.kind === "stroke");
  return (
    <div className="world-builder-inspect">
      <div className="world-builder-inspect__section">
        <strong>Active Tool</strong>
        <div>{sceneState.activeTool?.name ?? "None"}</div>
      </div>
      <div className="world-builder-inspect__section">
        <strong>Tunables</strong>
        <pre>{JSON.stringify(sceneState.tunables, null, 2)}</pre>
      </div>
      <div className="world-builder-inspect__section">
        <strong>Latest Stroke</strong>
        <div>
          {latestStroke ? `${latestStroke.brush} (${latestStroke.points} points)` : "No strokes yet"}
        </div>
      </div>
    </div>
  );
}
