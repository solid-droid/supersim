export type WorldToolMode = "select" | "brush" | "entity" | "terrain" | "inspect";

export interface BrushPlacementConfig {
  readonly brushId: string;
  readonly size: number;
  readonly opacity: number;
  readonly blendMode: "normal" | "multiply" | "additive" | "overlay";
}

export interface EntityPlacementConfig {
  readonly componentId: string;
  readonly variant: string;
  readonly scale: number;
  readonly snapToGrid: boolean;
}

export interface WorldBuilderState {
  readonly mode: WorldToolMode;
  readonly activeBrush: BrushPlacementConfig;
  readonly activeEntity: EntityPlacementConfig;
  readonly showPhysicsDebug: boolean;
}
