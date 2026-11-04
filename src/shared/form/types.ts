import type { ReactNode } from "react";

export type FormObjectListItem = Readonly<Record<string, string | number | boolean>>;
export type FormValue = string | number | boolean | readonly string[] | readonly FormObjectListItem[];
export type FormValues = Readonly<Record<string, FormValue>>;

export type FormFieldType = "text" | "number" | "toggle" | "select" | "list" | "action" | "template";

export interface FormOption {
  readonly value: string;
  readonly label: string;
}

export interface FormField {
  readonly id: string;
  readonly label?: string;
  readonly type: FormFieldType;
  readonly options?: readonly FormOption[];
  readonly defaultValue?: FormValue;
  readonly placeholder?: string;
  readonly callbackId?: string;
  readonly templateId?: string;
  readonly fullWidth?: boolean;
  readonly width?: string | number;
  readonly maxWidth?: string | number;
  readonly minWidth?: string | number;
  readonly height?: string | number;
  readonly maxHeight?: string | number;
  readonly minHeight?: string | number;
  readonly noScrollItems?: number;
  readonly hidden?: boolean;
  readonly showWhen?: {
    readonly fieldId: string;
    readonly equals?: FormValue;
    readonly notEquals?: FormValue;
  };
}

export interface FormHeaderAction {
  readonly id: string;
  readonly label: string;
  readonly callbackId?: string;
  readonly showWhen?: {
    readonly fieldId: string;
    readonly equals?: FormValue;
    readonly notEquals?: FormValue;
  };
}

interface FormContainerBase {
  readonly id: string;
  readonly title?: string;
  readonly callbackId?: string;
}

export interface FormColumn extends FormContainerBase {
  readonly fields?: readonly FormField[];
}

export interface FormRow extends FormContainerBase {
  readonly columns?: readonly FormColumn[];
  readonly fields?: readonly FormField[];
}

export interface FormSection extends FormContainerBase {
  readonly rows?: readonly FormRow[];
  readonly columns?: readonly FormColumn[];
  readonly fields?: readonly FormField[];
}

export interface FormGroup extends FormContainerBase {
  readonly sections?: readonly FormSection[];
  readonly rows?: readonly FormRow[];
  readonly columns?: readonly FormColumn[];
  readonly fields?: readonly FormField[];
}

export interface FormTab extends FormContainerBase {
  readonly headerActions?: readonly FormHeaderAction[];
  readonly groups?: readonly FormGroup[];
  readonly sections?: readonly FormSection[];
  readonly rows?: readonly FormRow[];
  readonly columns?: readonly FormColumn[];
  readonly fields?: readonly FormField[];
}

export interface FormConfig {
  readonly title?: string;
  readonly headerActions?: readonly FormHeaderAction[];
  readonly tabs?: readonly FormTab[];
  readonly groups?: readonly FormGroup[];
  readonly sections?: readonly FormSection[];
  readonly rows?: readonly FormRow[];
  readonly columns?: readonly FormColumn[];
  readonly fields?: readonly FormField[];
}

export interface BasicSetting {
  readonly id: string;
  readonly label?: string;
  readonly type: Exclude<FormFieldType, "action" | "template">;
  readonly options?: readonly FormOption[];
  readonly defaultValue?: FormValue;
}

export interface FormCallbackContext {
  readonly callbackId: string;
  readonly reason: "fieldChange" | "action";
  readonly values: FormValues;
  readonly fieldId?: string | undefined;
  readonly value?: FormValue | undefined;
}

export type FormCallbackMap = Readonly<Record<string, (context: FormCallbackContext) => void>>;

export interface FormTemplateContext {
  readonly field: FormField;
  readonly values: FormValues;
  onChange(fieldId: string, value: FormValue): void;
  triggerCallback(callbackId: string, fieldId?: string, value?: FormValue): void;
}

export type FormTemplateMap = Readonly<Record<string, (context: FormTemplateContext) => ReactNode>>;

export interface ConfigFormProps {
  readonly config: FormConfig;
  readonly values: FormValues;
  onChange(fieldId: string, value: FormValue): void;
  readonly callbacks?: FormCallbackMap | undefined;
  readonly templates?: FormTemplateMap | undefined;
}

export type FormContainerLike = {
  readonly groups?: readonly FormGroup[];
  readonly sections?: readonly FormSection[];
  readonly rows?: readonly FormRow[];
  readonly columns?: readonly FormColumn[];
  readonly fields?: readonly FormField[];
};
