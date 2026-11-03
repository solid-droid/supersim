import type { Running } from "../../boot.ts";
import { Status } from "./components/status.tsx";

export interface FooterProps {
  readonly running: Running;
}

/**
 * Footer component:
 * - Status readout line (workspace, backend, tier, fps).
 */
export function Footer({ running }: FooterProps) {
  return <Status running={running} />;
}
