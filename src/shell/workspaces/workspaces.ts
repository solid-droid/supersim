import type { GlassTile } from "@sim/ui";
import { FlaskConical, Globe, Settings, type LucideIcon } from "lucide-react";
import workspacesConfig from "./workspaces.json";

/**
 * A workspace tile. Its canvas is a plugin's own or its main option drawn large on a plain page.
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
  Globe,
  Settings,
  FlaskConical,
};

/** The active workspaces (World Builder, Settings, Workbench). */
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
