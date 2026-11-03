import { FloatButton, Panel, type OptionDef } from "@sim/ui";
import { Sparkles } from "lucide-react";

export interface AssistantProps {
  readonly assistantOption?: OptionDef | undefined;
  readonly isOpen: boolean;
  onToggle(): void;
  onClose(): void;
}

/**
 * Assistant floating button and collapsible side panel.
 */
export function Assistant({
  assistantOption,
  isOpen,
  onToggle,
  onClose,
}: AssistantProps) {
  if (!assistantOption) return null;

  return (
    <div className="shell__fade shell__assistant">
      {isOpen && (
        <Panel icon={Sparkles} title="Assistant" onClose={onClose}>
          {assistantOption.body()}
        </Panel>
      )}
      <FloatButton
        icon={Sparkles}
        label="Assistant"
        active={isOpen}
        onClick={onToggle}
      />
    </div>
  );
}
