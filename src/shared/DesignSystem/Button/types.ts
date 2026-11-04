import type { LucideIcon } from "lucide-react";

export type ButtonType = "icon-button" | "text-button";
export type ButtonStyle = "primary" | "toggle" | "ghost";

export interface BaseButtonConfig {
  readonly type: ButtonType;
  readonly style: ButtonStyle;
  readonly title: string;
  readonly on: boolean;
  readonly icon?: string;
}

export interface IconButtonProps {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly active?: boolean;
  readonly dashed?: boolean;
  readonly small?: boolean;
  readonly disabled?: boolean;
  readonly styleVariant?: ButtonStyle;
  readonly onClick?: () => void;
}
