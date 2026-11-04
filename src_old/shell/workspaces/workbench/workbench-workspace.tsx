import { Panel } from "@sim/ui";
import { FlaskConical } from "lucide-react";
import type { Running } from "../../../boot.ts";
import { BenchRunner } from "./bench-runner.tsx";

export interface WorkbenchWorkspaceProps {
  readonly running: Running;
  onClose(): void;
}

/**
 * Workbench / Testing Workspace:
 * - Scenario testing, brush testing, engine performance benchmarks.
 */
export function WorkbenchWorkspace({ running, onClose }: WorkbenchWorkspaceProps) {
  return (
    <div className="shell__page">
      <Panel icon={FlaskConical} title="Workbench" onClose={onClose}>
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <p className="sim-panel__sub" style={{ margin: 0 }}>
            Automated performance benchmarking and stress testing across standard scenarios.
          </p>
          <BenchRunner running={running} />
        </div>
      </Panel>
    </div>
  );
}
