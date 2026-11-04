import type { ReactNode } from "react";

export type SimpleTableAlign = "left" | "center" | "right";

export interface SimpleTableProps {
  readonly headers?: readonly string[];
  readonly rows: readonly (readonly ReactNode[])[];
  readonly emptyLabel?: string;
  readonly columnWidths?: readonly (string | number | undefined)[];
  readonly columnAligns?: readonly (SimpleTableAlign | undefined)[];
}
