import { FloatButton, GlassGrid, Panel, WORLD } from "@sim/ui";
import { CircleDot, Eye, EyeOff } from "lucide-react";
import { type MouseEvent, useEffect, useReducer, useState } from "react";
import type { Running } from "../../boot.ts";
import { registerAppOptions, SettingsWorkspace } from "../workspaces/settings/index.ts";
import { WorkbenchWorkspace } from "../workspaces/workbench/index.ts";
import { WorldBuilder } from "../workspaces/world-builder/index.ts";
import { WORKSPACES } from "../workspaces/workspaces.ts";
import { Container } from "./container.tsx";
import "./layout.css";

/** Re-renders whenever plugins add or remove tools and options, or the workspace or active tool changes. */
function useRegistry(running: Running): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => running.ui.subscribe(bump), [running]);
  useEffect(() => registerAppOptions(running), [running]);
}

/** Ctrl+Z / Ctrl+Shift+Z undo and redo on desktop. */
function useUndoKeys(running: Running): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      if (event.shiftKey) running.kernel.commands.redo();
      else running.kernel.commands.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running]);
}

export interface LayoutProps {
  readonly running: Running;
}

/**
 * Clean Shell Layout:
 * - Coordinates application workspaces (World Builder, Settings, Workbench).
 * - Full-screen glass workspace switcher.
 * - Global undo/redo keyboard shortcuts.
 */
export function Layout({ running }: LayoutProps) {
  const { ui } = running;
  const [hidden, setHidden] = useState(false);
  const [glass, setGlass] = useState(false);
  const [back, setBack] = useState(WORLD);

  useRegistry(running);
  useUndoKeys(running);

  const workspace = ui.workspace;
  const space = WORKSPACES.find((tile) => tile.id === workspace);
  const options = ui.options();
  const main = space?.main ? options.find((option) => option.id === space.main) : undefined;

  const custom = ui.canvas(workspace);
  const canvasType: "world" | "glass" | "own" | "page" =
    workspace === WORLD ? "world" : workspace === "settings" ? "glass" : custom ? "own" : "page";

  const switchTo = (id: string) => {
    if (id === ui.workspace) {
      setGlass(false);
      return;
    }
    if (id === "settings") setBack(ui.workspace);
    running.use<{ set(eids: readonly unknown[]): void }>("selection")?.set([]);
    ui.setWorkspace(id);
    setGlass(false);
  };

  // Close glass overlay when clicking outside
  const handleBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (glass && !target.closest(".shell__glass, .shell__top-left")) {
      setGlass(false);
    }
  };

  const tiles = WORKSPACES.map((tile) => ({
    ...tile,
    active: tile.id === workspace,
    disabled: false,
  }));

  return (
    <div
      className={`shell${hidden ? " shell--hidden" : ""}`}
      onClick={handleBackdropClick}
    >
      <Container running={running} canvasType={canvasType}>
        {/* 1. Glass Workspaces Switcher Overlay */}
        {glass && (
          <div className="shell__glass">
            <GlassGrid tiles={tiles} onPick={switchTo} />
          </div>
        )}

        {/* 2. Top Left Navigation Bar (Global across all workspaces) */}
        <div className="sim-row shell__top-left">
          <FloatButton
            icon={hidden ? EyeOff : Eye}
            label={hidden ? "Show buttons" : "Hide buttons"}
            small
            onClick={() => setHidden(!hidden)}
          />
          <span className="shell__fade shell__inline">
            <FloatButton
              icon={CircleDot}
              label="Workspaces"
              active={glass}
              onClick={() => setGlass(!glass)}
            />
          </span>
        </div>

        {/* 3. Primary Workspace Views */}
        {workspace === "settings" ? (
          <SettingsWorkspace running={running} onClose={() => switchTo(back)} />
        ) : workspace === "workbench" ? (
          <WorkbenchWorkspace running={running} onClose={() => switchTo("world")} />
        ) : canvasType === "page" && main ? (
          <div className="shell__page">
            <Panel icon={main.icon} title={space?.name ?? main.label}>
              {main.body()}
            </Panel>
          </div>
        ) : (
          <WorldBuilder
            running={running}
            hidden={hidden}
            glass={glass}
            onToggleHidden={() => setHidden((prev) => !prev)}
            onToggleGlass={() => setGlass((prev) => !prev)}
          />
        )}
      </Container>
    </div>
  );
}
