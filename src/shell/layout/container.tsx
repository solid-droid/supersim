import type { ReactNode } from "react";
import { useEffect } from "react";
import type { Running } from "../../boot.ts";
import { setRendererPaused } from "../../engine/index.ts";

export interface ContainerProps {
  readonly running: Running;
  readonly canvasType: "world" | "glass" | "own" | "page";
  readonly customContent?: ReactNode;
  readonly children?: ReactNode;
}

/**
 * The background view container where the 3D canvas and workspace canvas are kept.
 * Automatically pauses world rendering when another view or page completely covers it.
 */
export function Container({
  running,
  canvasType,
  customContent,
  children,
}: ContainerProps) {
  // Pause world drawing when covered by another view
  useEffect(() => {
    setRendererPaused(running, canvasType === "own" || canvasType === "page");
  }, [running, canvasType]);

  if (canvasType === "world") {
    return <>{children}</>;
  }

  return (
    <div className={`shell__canvas shell__canvas--${canvasType}`}>
      {canvasType === "own" && customContent}
      {children}
    </div>
  );
}
