export type WorkBenchMode = "brush" | "component";
export type PanelTab = "properties" | "code" | "graph";

export interface BrushPhysicsConfig {
  readonly enabled: boolean;
  readonly gravity: number;
  readonly friction: number;
  readonly restitution: number;
}

export interface BrushSettings {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly color: string;
  readonly textureUrl: string;
  readonly blendMode: "normal" | "multiply" | "screen" | "overlay" | "additive";
  readonly layers: number;
  readonly physics: BrushPhysicsConfig;
}

export interface ComponentRigConfig {
  readonly hasRig: boolean;
  readonly skeletonType: "humanoid" | "quadruped" | "prop" | "custom";
}

export interface ComponentSettings {
  readonly id: string;
  readonly name: string;
  readonly category: "npc" | "prop" | "environment" | "structure" | "weapon";
  readonly rig: ComponentRigConfig;
  readonly physicsEnabled: boolean;
  readonly mass: number;
  readonly isPublished: boolean;
}
