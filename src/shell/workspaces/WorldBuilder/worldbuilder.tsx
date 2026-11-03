/**
 * World Builder Workspace
 * - Interactive world creation and editing.
 * - Entity placement, brush stroke layering, and terrain sculpting.
 * - Physics, animation, and real-time interaction control.
 */
import { Panel } from "@sim/ui";
import { Globe } from "lucide-react";
import { useState } from "react";
import type { Running } from "../../../boot.ts";
import worldPresets from "./config/world-presets.json";
import { WorldBuilderPalette } from "./palette.tsx";
import { WorldPropertiesPanel } from "./properties-panel.tsx";
import { WorldBuilderToolbar } from "./toolbar.tsx";
import type { BrushPlacementConfig, EntityPlacementConfig, WorldToolMode } from "./types.ts";
import "./worldbuilder.css";

export interface WorldBuilderProps {
  readonly running: Running;
  onClose?(): void;
}

const defaultBrush = worldPresets.brushPresets[0] ?? {
  brushId: "default",
  size: 12,
  opacity: 1,
  blendMode: "normal",
};

const defaultEntity = worldPresets.entityPresets[0] ?? {
  componentId: "building.cottage",
  variant: "rustic",
  scale: 1,
  snapToGrid: true,
};

export function WorldBuilderWorkspace({ running: _running, onClose }: WorldBuilderProps) {
  const [mode, setMode] = useState<WorldToolMode>(worldPresets.defaultMode as WorldToolMode);
  const [showPhysics, setShowPhysics] = useState(false);
  const [activeBrush, setActiveBrush] = useState<BrushPlacementConfig>({
    brushId: defaultBrush.brushId,
    size: defaultBrush.size,
    opacity: defaultBrush.opacity,
    blendMode: defaultBrush.blendMode as BrushPlacementConfig["blendMode"],
  });
  const [activeEntity, setActiveEntity] = useState<EntityPlacementConfig>({
    componentId: defaultEntity.componentId,
    variant: defaultEntity.variant,
    scale: defaultEntity.scale,
    snapToGrid: defaultEntity.snapToGrid,
  });

  const panelProps = onClose ? { onClose } : {};

  return (
    <Panel icon={Globe} title="World Builder" {...panelProps}>
      <div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "8px 0" }}>
        <WorldBuilderToolbar
          mode={mode}
          showPhysics={showPhysics}
          onSelectMode={setMode}
          onTogglePhysics={() => setShowPhysics(!showPhysics)}
        />

        {(mode === "brush" || mode === "entity") && (
          <WorldBuilderPalette
            mode={mode}
            activeBrush={activeBrush}
            activeEntity={activeEntity}
            onChangeBrush={setActiveBrush}
            onChangeEntity={setActiveEntity}
          />
        )}

        <WorldPropertiesPanel showPhysicsDebug={showPhysics} />
      </div>
    </Panel>
  );
}

export default WorldBuilderWorkspace;
