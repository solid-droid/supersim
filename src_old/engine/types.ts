import type { ViewHost } from "@sim/plugin-render";

export type { ViewHost };

export interface RenderServiceLike {
  readonly backend?: string;
  readonly adapter?: string;
  setPaused?(paused: boolean): void;
  readonly scene?: {
    traverse(fn: (o: { isPointLight?: boolean; visible: boolean }) => void): void;
  };
  readonly renderer?: {
    shadowMap: { enabled: boolean };
  };
}

export interface FrameLoop {
  readonly handle: number;
  stop(): void;
}

export interface EnginePerfSnapshot {
  readonly fps: number;
  readonly frameMs: number;
  readonly worstMs: number;
  readonly systems: readonly {
    readonly name: string;
    readonly ms: number;
    readonly overruns: number;
    readonly failed: boolean;
  }[];
  readonly drawCalls: number;
  readonly gpuMs: number;
  readonly scale: number;
  readonly displayHz: number;
  readonly triangles: number;
  readonly entities: number;
  readonly backend: string;
  readonly adapter: string;
}

export interface BenchRow {
  readonly scenario: string;
  readonly gpuMs: number;
  readonly cpuMs: number;
  readonly fps: number;
}
