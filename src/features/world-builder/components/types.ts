import type { BasicSetting, FormConfig, FormValues } from "../../../shared/form/form";
import type { ButtonStyle } from "../../../shared/DesignSystem/Button";

export type ViewSettingType = "toggle" | "select" | "number" | "text" | "list";

export interface ViewSettingOption {
  readonly value: string;
  readonly label: string;
}

export interface ViewSetting extends BasicSetting {}

export interface ViewConfig {
  readonly title?: string;
  readonly settings?: readonly ViewSetting[];
  readonly form?: FormConfig;
  readonly callbackId?: string;
  readonly top?: string | number;
  readonly right?: string | number;
  readonly bottom?: string | number;
  readonly left?: string | number;
  readonly width?: string | number;
  readonly maxWidth?: string | number;
  readonly minWidth?: string | number;
  readonly height?: string | number;
  readonly maxHeight?: string | number;
  readonly minHeight?: string | number;
}

export type ViewValues = FormValues;

export interface ViewSettingButton {
  readonly id: string;
  readonly icon: string;
  readonly title: string;
  readonly style?: ButtonStyle;
}

export interface ViewSettingButtonInput {
  readonly id: string;
  readonly icon?: string;
  readonly title?: string;
  readonly style?: ButtonStyle;
  readonly button?: {
    readonly icon?: string;
    readonly title?: string;
    readonly style?: ButtonStyle;
    readonly type?: ButtonStyle;
  };
}

export interface ViewModuleConfig {
  readonly popover: ViewConfig;
  readonly settingsButtons?: readonly ViewSettingButtonInput[];
}

export function normalizeSettingButtons(inputs: readonly ViewSettingButtonInput[] | undefined): ViewSettingButton[] {
  return (inputs ?? []).map((input) => {
    const style = input.button?.style ?? input.button?.type ?? input.style;
    return {
      id: input.id,
      icon: input.button?.icon ?? input.icon ?? "settings2",
      title: input.button?.title ?? input.title ?? input.id,
      ...(style ? { style } : {}),
    };
  });
}
