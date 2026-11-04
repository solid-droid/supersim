export type SettingType =
  | "tier"
  | "graphics-chip"
  | "toggle"
  | "slider"
  | "select"
  | "color"
  | "button";

export interface SettingOption {
  readonly label: string;
  readonly value: string | number;
}

export interface SettingItem {
  readonly id: string;
  readonly type: SettingType;
  readonly label: string;
  readonly description?: string;
  readonly configKey?: string;
  readonly default?: unknown;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly options?: readonly SettingOption[];
}

export interface SettingsSection {
  readonly title: string;
  readonly description?: string;
  readonly columns?: number;
  readonly items: readonly SettingItem[];
}

export interface SettingsTab {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly description: string;
  readonly sections: readonly SettingsSection[];
}

export interface SettingsConfig {
  readonly tabs: readonly SettingsTab[];
}
