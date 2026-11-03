import { FloatButton } from "@sim/ui";
import { Box, Eye, Hand, Mountain, Paintbrush } from "lucide-react";
import type { WorldToolMode } from "./types.ts";

export interface WorldBuilderToolbarProps {
  readonly mode: WorldToolMode;
  readonly showPhysics: boolean;
  onSelectMode(mode: WorldToolMode): void;
  onTogglePhysics(): void;
}

export function WorldBuilderToolbar({
  mode,
  showPhysics,
  onSelectMode,
  onTogglePhysics,
}: WorldBuilderToolbarProps) {
  return (
    <div className="sim-row" style={{ gap: "6px" }}>
      <FloatButton
        icon={Hand}
        label="Select & Navigate"
        active={mode === "select"}
        onClick={() => onSelectMode("select")}
      />
      <FloatButton
        icon={Paintbrush}
        label="Brush Paint"
        active={mode === "brush"}
        onClick={() => onSelectMode("brush")}
      />
      <FloatButton
        icon={Box}
        label="Place Component"
        active={mode === "entity"}
        onClick={() => onSelectMode("entity")}
      />
      <FloatButton
        icon={Mountain}
        label="Terrain Sculpt"
        active={mode === "terrain"}
        onClick={() => onSelectMode("terrain")}
      />
      <FloatButton
        icon={Eye}
        label={showPhysics ? "Hide Physics" : "Show Physics"}
        active={showPhysics}
        onClick={onTogglePhysics}
      />
    </div>
  );
}
