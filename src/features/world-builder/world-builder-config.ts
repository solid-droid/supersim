export interface CameraPose {
  readonly fov: number;
  readonly near: number;
  readonly far: number;
  readonly position: readonly [number, number, number];
  readonly lookAt: readonly [number, number, number];
}

export interface WorldBuilderPalette {
  readonly background: string;
  readonly fog: string;
  readonly ground: string;
  readonly keyLight: string;
  readonly fillLight: string;
  readonly hemiSky: string;
  readonly hemiGround: string;
}

export function createWorldBuilderPalette(): WorldBuilderPalette {
  return {
    background: "#0f172a",
    fog: "#1e293b",
    ground: "#334155",
    keyLight: "#ffe5b4",
    fillLight: "#a5b4fc",
    hemiSky: "#bfdbfe",
    hemiGround: "#0f172a",
  };
}

export function createDefaultCameraPose(): CameraPose {
  return {
    fov: 55,
    near: 0.1,
    far: 500,
    position: [14, 11, 14],
    lookAt: [0, 0, 0],
  };
}
