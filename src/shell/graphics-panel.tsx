import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { Running } from "../boot.ts";

/** Whether the app runs inside the desktop shell (Tauri), which can choose the graphics chip. */
export const inDesktopApp = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

interface Chip {
  readonly id: string;
  readonly name: string;
  readonly memory_mb: number;
  readonly software: boolean;
}
interface GraphicsInfo {
  readonly choice: string;
  readonly chips: readonly Chip[];
  readonly args: string;
}

const size = (mb: number) =>
  mb >= 1024 ? `${Math.round(mb / 1024)} GB` : mb > 0 ? `${mb} MB` : "shared memory";

/**
 * Settings > Graphics chip (desktop app only): every chip on this machine, the one drawing now, and the choice for
 * the next start. A web page can't pick the chip on Windows; the app's shell starts the web view on it instead.
 */
export function GraphicsPanel({ running }: { readonly running: Running }) {
  const [info, setInfo] = useState<GraphicsInfo>();
  const [picked, setPicked] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    invoke<GraphicsInfo>("graphics_info")
      .then((found) => {
        setInfo(found);
        setPicked(found.choice);
      })
      .catch((error: unknown) => setProblem(String(error)));
  }, []);
  const drawing = running.use<{ adapter: string }>("render")?.adapter || "starting…";
  if (problem) return <div className="files__card files__card--problem">{problem}</div>;
  if (!info) return <div className="files__note">Looking for graphics chips…</div>;

  // Chips come fastest first (most video memory); the web view can only be told "fast" or "power-saving".
  const real = info.chips.filter((chip) => !chip.software);
  const fast = real[0];
  const saver = real.length > 1 ? real[real.length - 1] : undefined;
  const named = (chip: Chip | undefined, fallback: string) =>
    chip ? `${chip.name} · ${size(chip.memory_mb)}` : fallback;
  const options = [
    { id: "best", label: "Best", note: named(fast, "the fast chip") },
    { id: "battery saver", label: "Battery saver", note: named(saver, "the power-saving chip") },
  ];
  const as = (choice: string) => (choice === "battery saver" ? "battery saver" : "best");
  const changed = as(picked) !== as(info.choice);
  return (
    <>
      <div className="files__note">Drawing on: {drawing}</div>
      {options.map((option) => (
        <label key={option.id} className="sim-list__item graphics__option">
          <input
            type="radio"
            name="graphics-chip"
            checked={as(picked) === option.id}
            onChange={() => setPicked(option.id)}
          />
          <span>{option.label}</span>
          <small>{option.note}</small>
        </label>
      ))}
      <div className="sim-history__actions">
        <button
          type="button"
          disabled={!changed}
          onClick={() =>
            void invoke("set_graphics", { chip: picked })
              .then(() => invoke("restart_app"))
              .catch((error: unknown) => setProblem(String(error)))
          }
        >
          save and restart
        </button>
      </div>
      <div className="files__note">
        The chip is chosen when the app starts, so changing it restarts SuperSim. If Windows Settings pins
        this app to a chip, Windows wins.
      </div>
    </>
  );
}
