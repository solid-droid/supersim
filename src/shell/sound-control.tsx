import { FloatButton } from "@sq/sim-ui";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import type { Running } from "../boot.ts";

/**
 * The sound button by Player mode: a tap opens mute and a volume slider. It changes the audio plugin's own
 * settings (`audio.sound`, `audio.master`), so the Settings panel shows the same values. Not an edit of the world,
 * so it doesn't go into undo.
 */
export function SoundControl({ running }: { readonly running: Running }) {
  const layer = running.kernel.active;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const stops = [layer.watch("audio.sound", bump), layer.watch("audio.master", bump)];
    return () => {
      for (const stop of stops) stop();
    };
  }, [layer]);
  const [open, setOpen] = useState(false);
  const on = (layer.get("audio.sound") ?? true) !== false;
  const volume = Number(layer.get("audio.master") ?? 0.8);
  const icon = !on || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return (
    <span className="shell__sound">
      <FloatButton
        icon={icon}
        label={on ? "Sound" : "Sound (muted)"}
        active={open}
        onClick={() => setOpen(!open)}
      />
      {open && (
        <span className="shell__sound-panel">
          <button
            type="button"
            className="shell__mute"
            aria-pressed={!on}
            onClick={() => layer.set("audio.sound", !on)}
          >
            {on ? "mute" : "unmute"}
          </button>
          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => {
              layer.set("audio.master", Number(e.target.value));
              if (!on) layer.set("audio.sound", true);
            }}
          />
        </span>
      )}
    </span>
  );
}
