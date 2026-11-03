import { Panel } from "@sim/ui";
import { Settings } from "lucide-react";
import type { Running } from "../../../boot.ts";
import { SettingsForms } from "./settings-panels.tsx";

export interface SettingsWorkspaceProps {
  readonly running: Running;
  onClose(): void;
}

/**
 * Settings Workspace:
 * - Direct glass view for all system and plugin settings.
 */
export function SettingsWorkspace({ running, onClose }: SettingsWorkspaceProps) {
  return (
    <div className="shell__page">
      <Panel icon={Settings} title="Settings" onClose={onClose}>
        <SettingsForms running={running} />
      </Panel>
    </div>
  );
}
