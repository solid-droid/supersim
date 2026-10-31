import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** The workspace everything belongs to unless it says otherwise. */
export const WORLD = "world";
/** An option's `workspace` for "in every workspace's more options" (saving the project, say). */
export const EVERY_WORKSPACE = "*";

/**
 * A tool: a round button in the top row (if a favourite) and a tile in "All tools" (plan §3.5). Tools are things
 * you pick and then use on the canvas: brushes, inspect, erase.
 */
export interface ToolDef {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Group in the "All tools" list, e.g. "select", "structure", "nature". */
  readonly group: string;
  /** Shown in the top row by default (until the user changes favourites). */
  readonly favourite?: boolean;
  /** Lower comes first in the row (default 0). */
  readonly order?: number;
  /** The workspace it works in (default the World Builder). */
  readonly workspace?: string;
}

/** A settings option in the right-hand column: a round button that opens its body in the one panel. */
export interface OptionDef {
  readonly id: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Pinned in the column; others sit behind "⋮". */
  readonly pinned?: boolean;
  /** Lower comes first. */
  readonly order?: number;
  /** The workspace whose column it sits in (default the World Builder; `EVERY_WORKSPACE` for all of them). */
  readonly workspace?: string;
  body(): ReactNode;
}

/** The panels made of sections: settings, colours and on/off utilities of the picked tool or inspected thing. */
export type SectionPanel = "tool" | "colour" | "utilities";

/**
 * A part of a tool panel: what a plugin shows for the picked tool or the inspected thing. Returns null when it has
 * nothing to say (the panel shows the sections that do).
 */
export interface SectionDef {
  readonly id: string;
  /** Which panel it belongs to (default "tool"). */
  readonly panel?: SectionPanel;
  readonly order?: number;
  body(): ReactNode | null;
}

/** A workspace's own canvas, drawn full screen in place of the world (the Work Bench's test stage, say). */
export interface CanvasDef {
  readonly workspace: string;
  render(): ReactNode;
}

/**
 * The "ui" service: plugins add tools, options, tool settings and canvases; the shell shows them. Plugins never
 * import the shell, only this contract (engineering.md §2).
 */
export interface UiRegistry {
  addTool(tool: ToolDef): () => void;
  addOption(option: OptionDef): () => void;
  addSection(section: SectionDef): () => void;
  addCanvas(canvas: CanvasDef): () => void;
  tools(): readonly ToolDef[];
  options(): readonly OptionDef[];
  sections(panel: SectionPanel): readonly SectionDef[];
  canvas(workspace: string): CanvasDef | undefined;
  /** The workspace on screen. */
  readonly workspace: string;
  setWorkspace(id: string): void;
  /** The picked tool (highlighted; tapping it again clears it), or undefined for plain selecting. */
  readonly activeTool: string | undefined;
  setActiveTool(id: string | undefined): void;
  /** Opens an option's panel from code (e.g. tool settings after selecting something). */
  openOption(id: string): void;
  /** The option the shell should open next; the shell reads and clears it. */
  takeRequestedOption(): string | undefined;
  /** Called on every change (tools, options, workspace, active tool); returns a stop function. */
  subscribe(listener: () => void): () => void;
}

/** Whether a tool or option belongs in a workspace. */
export function inWorkspace(item: { readonly workspace?: string }, workspace: string): boolean {
  const own = item.workspace ?? WORLD;
  return own === workspace || own === EVERY_WORKSPACE;
}

const byOrder = (a: { readonly order?: number }, b: { readonly order?: number }) =>
  (a.order ?? 0) - (b.order ?? 0);

export function createUiRegistry(): UiRegistry {
  const tools = new Map<string, ToolDef>();
  const options = new Map<string, OptionDef>();
  const sections = new Map<string, SectionDef>();
  const canvases = new Map<string, CanvasDef>();
  const listeners = new Set<() => void>();
  const state: { active: string | undefined; requested: string | undefined; workspace: string } = {
    active: undefined,
    requested: undefined,
    workspace: WORLD,
  };
  const changed = () => {
    for (const listener of listeners) listener();
  };
  const add = <T>(map: Map<string, T>, key: string, item: T) => {
    map.set(key, item);
    changed();
    return () => {
      if (map.get(key) === item) map.delete(key);
      changed();
    };
  };
  return {
    addTool(tool) {
      const remove = add(tools, tool.id, tool);
      return () => {
        if (state.active === tool.id && tools.get(tool.id) === tool) state.active = undefined;
        remove();
      };
    },
    addOption: (option) => add(options, option.id, option),
    addSection: (section) => add(sections, section.id, section),
    addCanvas: (canvas) => add(canvases, canvas.workspace, canvas),
    tools: () => [...tools.values()].sort(byOrder),
    options: () => [...options.values()].sort(byOrder),
    sections: (panel) =>
      [...sections.values()].filter((section) => (section.panel ?? "tool") === panel).sort(byOrder),
    canvas: (workspace) => canvases.get(workspace),
    get workspace() {
      return state.workspace;
    },
    setWorkspace(id) {
      if (state.workspace === id) return;
      state.workspace = id;
      // A tool works in its own workspace only.
      const tool = state.active === undefined ? undefined : tools.get(state.active);
      if (tool && !inWorkspace(tool, id)) state.active = undefined;
      changed();
    },
    get activeTool() {
      return state.active;
    },
    setActiveTool(id) {
      state.active = id;
      changed();
    },
    openOption(id) {
      state.requested = id;
      changed();
    },
    takeRequestedOption() {
      const id = state.requested;
      state.requested = undefined;
      return id;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
