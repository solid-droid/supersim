import type { GlassTile } from "@sim/ui";
import {
  AudioWaveform,
  Folders,
  Globe,
  Orbit,
  Route,
  Settings,
  Smile,
  Sparkles,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import workspacesConfig from "./workspaces.json";

/**
 * A workspace tile. Its canvas is a plugin's own (the Work Bench stage), or else its `main` option drawn large on a
 * plain page; the right column holds the workspace's other options. The tile is faint until either is installed.
 */
export interface Workspace extends GlassTile {
  readonly main?: string;
}

export interface WorkspaceConfigEntry {
  readonly id: string;
  readonly icon: string;
  readonly name: string;
  readonly note: string;
  readonly main?: string;
  readonly disabled?: boolean;
}

const ICON_MAP: Record<string, LucideIcon> = {
  Folders,
  Globe,
  Wrench,
  Smile,
  Users,
  Route,
  AudioWaveform,
  Orbit,
  Sparkles,
  Settings,
};

/** The workspaces loaded from workspaces.json config. */
export const WORKSPACES: readonly Workspace[] = (
  workspacesConfig as readonly WorkspaceConfigEntry[]
).map((entry) => ({
  id: entry.id,
  name: entry.name,
  note: entry.note,
  icon: ICON_MAP[entry.icon] ?? Globe,
  ...(entry.main ? { main: entry.main } : {}),
  ...(entry.disabled !== undefined ? { disabled: entry.disabled } : {}),
}));
