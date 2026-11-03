import { Panel } from "@sim/ui";
import { Cpu, History, Sliders } from "lucide-react";
import type { Running } from "../../../boot.ts";
import { GraphicsPanel, HistoryList, inDesktopApp, QualityChoice } from "./settings-panels.tsx";

/** Registers standard application-level options (Quality, Graphics, History) into ui.options. */
export function registerAppOptions(running: Running): () => void {
  const { ui } = running;
  const cleans: (() => void)[] = [];

  cleans.push(
    ui.addOption({
      id: "app.history",
      label: "History",
      icon: History,
      order: 100,
      body: () => (
        <Panel icon={History} title="History">
          <HistoryList running={running} />
        </Panel>
      ),
    }),
  );

  cleans.push(
    ui.addOption({
      id: "app.quality",
      label: "Quality",
      icon: Sliders,
      order: 10,
      body: () => (
        <Panel icon={Sliders} title="Quality">
          <QualityChoice running={running} />
        </Panel>
      ),
    }),
  );

  if (inDesktopApp()) {
    cleans.push(
      ui.addOption({
        id: "app.graphics",
        label: "Graphics",
        icon: Cpu,
        order: 20,
        body: () => (
          <Panel icon={Cpu} title="Graphics Adapter">
            <GraphicsPanel running={running} />
          </Panel>
        ),
      }),
    );
  }

  return () => {
    for (const clean of cleans) clean();
  };
}
