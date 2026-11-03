import type { OptionDef } from "@sim/ui";
import type { Running } from "../../boot.ts";
import { Assistant } from "./components/assistant.tsx";
import { Status } from "./components/status.tsx";

export interface FooterProps {
  readonly running: Running;
  readonly assistantOption?: OptionDef | undefined;
  readonly isAssistantOpen: boolean;
  readonly showAssistant: boolean;
  onToggleAssistant(): void;
  onCloseAssistant(): void;
}

/**
 * Footer component:
 * - Status readout line (workspace, backend, tier, fps).
 * - Floating Assistant trigger button & panel.
 */
export function Footer({
  running,
  assistantOption,
  isAssistantOpen,
  showAssistant,
  onToggleAssistant,
  onCloseAssistant,
}: FooterProps) {
  return (
    <>
      <Status running={running} />
      {showAssistant && (
        <Assistant
          assistantOption={assistantOption}
          isOpen={isAssistantOpen}
          onToggle={onToggleAssistant}
          onClose={onCloseAssistant}
        />
      )}
    </>
  );
}
