/**
 * Work Bench Workspace
 * - Brush Builder: create, configure, layer, and test custom brushes.
 * - Component Work Bench: create, assemble, rig, and configure dynamic components.
 * - Real-time Preview Panel, Code Panel, Graph Panel, and Undo/Redo support.
 */
import { Panel } from "@sim/ui";
import { Brush, Code, Network, Redo, Undo, Upload, Wrench } from "lucide-react";
import { useState } from "react";
import type { Running } from "../../../boot.ts";
import brushPresets from "./config/brush-presets.json";
import componentTemplates from "./config/component-templates.json";
import { BrushBuilderView } from "./modes/brush-builder.tsx";
import { ComponentBuilderView } from "./modes/component-builder.tsx";
import { CodeGraphPanel } from "./panels/code-graph-panel.tsx";
import { PreviewPanel } from "./panels/preview-panel.tsx";
import type { BrushSettings, ComponentSettings, PanelTab, WorkBenchMode } from "./types.ts";
import "./workbench.css";

export interface WorkBenchProps {
  readonly running: Running;
  onClose?(): void;
}

const defaultBrushPreset = (brushPresets as readonly BrushSettings[])[0] ?? {
  id: "brush-1",
  name: "Custom Terrain Brush",
  size: 16,
  color: "#4ade80",
  textureUrl: "",
  blendMode: "normal",
  layers: 1,
  physics: { enabled: false, gravity: 9.8, friction: 0.5, restitution: 0.2 },
};

const defaultComponentTemplate = (componentTemplates as readonly ComponentSettings[])[0] ?? {
  id: "comp-1",
  name: "New NPC",
  category: "npc",
  rig: { hasRig: true, skeletonType: "humanoid" },
  physicsEnabled: true,
  mass: 70,
  isPublished: false,
};

export function WorkBenchWorkspace({ running, onClose }: WorkBenchProps) {
  const [mode, setMode] = useState<WorkBenchMode>("brush");
  const [tab, setTab] = useState<PanelTab>("properties");
  const [isPlaying, setIsPlaying] = useState(false);

  const [brushSettings, setBrushSettings] = useState<BrushSettings>(defaultBrushPreset);
  const [componentSettings, setComponentSettings] = useState<ComponentSettings>(defaultComponentTemplate);

  const commands = running.kernel.commands;
  const panelProps = onClose ? { onClose } : {};

  return (
    <Panel icon={Wrench} title="Work Bench" {...panelProps}>
      <div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "8px 0" }}>
        {/* Top Controls: Mode Switcher, Undo/Redo, Publish */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <div className="sim-history__actions" style={{ margin: 0 }}>
            <button
              type="button"
              aria-pressed={mode === "brush"}
              onClick={() => setMode("brush")}
            >
              <Brush size={14} style={{ marginRight: "4px", verticalAlign: "middle" }} />
              Brush Builder
            </button>
            <button
              type="button"
              aria-pressed={mode === "component"}
              onClick={() => setMode("component")}
            >
              <Wrench size={14} style={{ marginRight: "4px", verticalAlign: "middle" }} />
              Component Builder
            </button>
          </div>

          <div style={{ display: "flex", gap: "4px" }}>
            <button
              type="button"
              disabled={!commands.canUndo()}
              onClick={() => commands.undo()}
              title="Undo"
            >
              <Undo size={14} />
            </button>
            <button
              type="button"
              disabled={!commands.canRedo()}
              onClick={() => commands.redo()}
              title="Redo"
            >
              <Redo size={14} />
            </button>
            <button
              type="button"
              onClick={() => {
                if (mode === "component") {
                  setComponentSettings((s) => ({ ...s, isPublished: true }));
                }
              }}
              title="Publish to World Builder"
            >
              <Upload size={14} style={{ marginRight: "4px", verticalAlign: "middle" }} />
              Publish
            </button>
          </div>
        </div>

        {/* Viewport Preview */}
        <PreviewPanel
          title={mode === "brush" ? `${brushSettings.name} Preview` : `${componentSettings.name} Preview`}
          isPlaying={isPlaying}
          onTogglePlay={() => setIsPlaying(!isPlaying)}
        />

        {/* Sub-panel Tabs (Properties, Code, Graph) */}
        <div className="sim-history__actions" style={{ margin: 0 }}>
          <button
            type="button"
            aria-pressed={tab === "properties"}
            onClick={() => setTab("properties")}
          >
            Properties
          </button>
          <button
            type="button"
            aria-pressed={tab === "code"}
            onClick={() => setTab("code")}
          >
            <Code size={14} style={{ marginRight: "4px", verticalAlign: "middle" }} />
            Code
          </button>
          <button
            type="button"
            aria-pressed={tab === "graph"}
            onClick={() => setTab("graph")}
          >
            <Network size={14} style={{ marginRight: "4px", verticalAlign: "middle" }} />
            Graph
          </button>
        </div>

        {/* Active Tab Content */}
        {tab === "properties" && (
          mode === "brush" ? (
            <BrushBuilderView settings={brushSettings} onChange={setBrushSettings} />
          ) : (
            <ComponentBuilderView settings={componentSettings} onChange={setComponentSettings} />
          )
        )}

        {(tab === "code" || tab === "graph") && <CodeGraphPanel mode={tab} />}
      </div>
    </Panel>
  );
}

export default WorkBenchWorkspace;
