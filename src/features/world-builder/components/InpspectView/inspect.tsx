import {
  ConfigForm,
  createFormConfigFromSettings,
  type FormCallbackMap,
  type FormTemplateMap,
  type FormValue,
} from "../../../../shared/form/form";
import configJson from "./config.json";
import { normalizeSettingButtons, type ViewConfig, type ViewModuleConfig, type ViewSettingButton, type ViewValues } from "../types";

export interface InspectViewProps {
  readonly values: ViewValues;
  readonly callbacks?: FormCallbackMap;
  readonly templates?: FormTemplateMap;
  onChange(id: string, value: FormValue): void;
}

const viewConfig = configJson as ViewModuleConfig;

export function getInspectPopoverConfig(): ViewConfig {
  return viewConfig.popover;
}

export function getInspectSettingsButtons(): readonly ViewSettingButton[] {
  return normalizeSettingButtons(viewConfig.settingsButtons);
}

export function InspectView({ values, callbacks, templates, onChange }: InspectViewProps) {
  const popover = viewConfig.popover;
  const formConfig = popover.form ?? createFormConfigFromSettings(popover.title, popover.settings);
  return <ConfigForm config={formConfig} values={values} onChange={onChange} callbacks={callbacks} templates={templates} />;
}
