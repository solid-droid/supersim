import { FloatButton } from "@sim/ui";
import { Eye, Play, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { useState } from "react";

export interface PreviewPanelProps {
  readonly title?: string;
  readonly isPlaying?: boolean;
  onTogglePlay?(): void;
  onResetView?(): void;
}

export function PreviewPanel({
  title = "Viewport Preview",
  isPlaying = false,
  onTogglePlay,
  onResetView,
}: PreviewPanelProps) {
  const [wireframe, setWireframe] = useState(false);
  const [zoom, setZoom] = useState(1);

  return (
    <div
      style={{
        border: "1px solid rgba(255, 255, 255, 0.12)",
        borderRadius: "8px",
        overflow: "hidden",
        backgroundColor: "rgba(0, 0, 0, 0.35)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "6px 10px",
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
          fontSize: "12px",
        }}
      >
        <span>{title}</span>
        <div style={{ display: "flex", gap: "4px" }}>
          <FloatButton
            icon={Play}
            label={isPlaying ? "Pause Preview" : "Play Preview"}
            small
            active={isPlaying}
            onClick={() => onTogglePlay?.()}
          />
          <FloatButton
            icon={Eye}
            label={wireframe ? "Shaded" : "Wireframe"}
            small
            active={wireframe}
            onClick={() => setWireframe(!wireframe)}
          />
          <FloatButton
            icon={ZoomIn}
            label="Zoom In"
            small
            onClick={() => setZoom((z) => Math.min(2.5, z + 0.1))}
          />
          <FloatButton
            icon={ZoomOut}
            label="Zoom Out"
            small
            onClick={() => setZoom((z) => Math.max(0.4, z - 0.1))}
          />
          <FloatButton
            icon={RotateCcw}
            label="Reset Camera"
            small
            onClick={() => onResetView?.()}
          />
        </div>
      </div>

      <div
        style={{
          minHeight: "160px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "rgba(255, 255, 255, 0.4)",
          fontSize: "13px",
        }}
      >
        <span>Preview Stage (scale: {zoom.toFixed(1)}x · {wireframe ? "wireframe" : "shaded"})</span>
      </div>
    </div>
  );
}
