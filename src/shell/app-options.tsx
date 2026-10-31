import { Cpu, History, Monitor, SlidersHorizontal, Video } from "lucide-react";
import type { Running } from "../boot.ts";
import { GraphicsPanel, inDesktopApp } from "./graphics-panel.tsx";
import { HistoryList, QualityChoice, SettingsForms } from "./panels.tsx";

/**
 * The app's own options, added through the same "ui" registry plugins use (one code path for every option).
 * Returns a function that removes them.
 */
export function registerAppOptions(running: Running): () => void {
  const removers = [
    running.ui.addOption({
      id: "app.history",
      label: "History",
      icon: History,
      pinned: true,
      order: 90,
      body: () => <HistoryList running={running} />,
    }),
    running.ui.addOption({
      id: "app.camera",
      workspace: "settings",
      pinned: true,
      label: "Camera",
      icon: Video,
      order: 20,
      body: () => <SettingsForms running={running} ids={["camera"]} />,
    }),
    running.ui.addOption({
      id: "app.renderer",
      workspace: "settings",
      pinned: true,
      label: "Renderer",
      icon: Monitor,
      order: 30,
      body: () => <SettingsForms running={running} ids={["render"]} />,
    }),
    running.ui.addOption({
      id: "app.quality",
      workspace: "settings",
      pinned: true,
      label: "Quality",
      icon: SlidersHorizontal,
      order: 40,
      body: () => <QualityChoice running={running} />,
    }),
    // The desktop app can choose the graphics chip (a web page can't on Windows).
    ...(inDesktopApp()
      ? [
          running.ui.addOption({
            id: "app.graphics",
            label: "Graphics chip",
            icon: Cpu,
            workspace: "settings",
            pinned: true,
            order: 35,
            body: () => <GraphicsPanel running={running} />,
          }),
        ]
      : []),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
