export interface PropertiesPanelProps {
  readonly selectedEntityId?: string | undefined;
  readonly showPhysicsDebug: boolean;
  onDeselect?(): void;
}

export function WorldPropertiesPanel({
  selectedEntityId,
  showPhysicsDebug,
}: PropertiesPanelProps) {
  return (
    <div className="sim-panel__sub" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <div>
        <strong>Selected Entity: </strong>
        <span>{selectedEntityId ?? "None"}</span>
      </div>
      <div>
        <strong>Physics Debug: </strong>
        <span>{showPhysicsDebug ? "Enabled" : "Disabled"}</span>
      </div>
    </div>
  );
}
