import type { SectionPanel, UiRegistry } from "@sq/sim-ui";
import { Fragment, useEffect, useReducer } from "react";

const EMPTY: Readonly<Record<SectionPanel, string>> = {
  tool: "Pick a tool to set it up before you draw, or pick Inspect and tap something to change it.",
  colour: "Pick a tool, or inspect something, to choose its colours here.",
  utilities: "Pick a tool, or inspect something, to switch its extras (chimneys, clutter…) on or off here.",
};

/**
 * A tool panel (settings, colours or utilities): whatever plugins have to say about the picked tool or the inspected thing (the
 * inspector, a brush's tunables…), one section after another. Follows the selection and the picked tool.
 */
export function ToolSettings({
  panel,
  ui,
  subscribe,
}: {
  readonly panel: SectionPanel;
  readonly ui: UiRegistry;
  subscribe(fn: () => void): () => void;
}) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribe(bump), [subscribe]);
  const parts = ui
    .sections(panel)
    .map((section) => ({ id: section.id, body: section.body() }))
    .filter((part) => part.body !== null);
  if (parts.length === 0) return <div className="files__note">{EMPTY[panel]}</div>;
  // A control changed something outside React (a brush's next params, a stroke through a command): draw again
  // right away, or controlled inputs (switches, sliders) snap back to the old value.
  return (
    <div className="gm-tool-settings" onChange={bump} onClickCapture={() => queueMicrotask(bump)}>
      {parts.map((part) => (
        <Fragment key={part.id}>{part.body}</Fragment>
      ))}
    </div>
  );
}
