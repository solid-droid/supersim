import type { BasicSetting, FormCallbackMap, FormConfig, FormContainerLike, FormValue, FormValues } from "./types";

export function emitCallback(
  callbackId: string | undefined,
  callbacks: FormCallbackMap | undefined,
  reason: "fieldChange" | "action",
  values: FormValues,
  fieldId?: string,
  value?: FormValue,
) {
  if (!callbackId || !callbacks) return;
  const callback = callbacks[callbackId];
  if (!callback) return;
  const context = fieldId === undefined && value === undefined ? { callbackId, reason, values } : { callbackId, reason, values, fieldId, value };
  callback(context);
}

export function createFormConfigFromSettings(title: string | undefined, settings: readonly BasicSetting[] | undefined): FormConfig {
  const baseSection = {
    id: "default-section",
    fields: (settings ?? []).map((setting) => ({
      ...setting,
      fullWidth: !setting.label,
    })),
  };
  if (title === undefined) {
    return { sections: [baseSection] };
  }
  return { title, sections: [baseSection] };
}

export function collectFormDefaults(config: FormConfig | undefined): Record<string, FormValue> {
  const defaults: Record<string, FormValue> = {};
  if (!config) return defaults;

  const collectFromNodeRows = (rows: readonly unknown[] | undefined) => {
    if (!rows) return;
    rows.forEach((row) => {
      if (!row || typeof row !== "object") return;
      const node = row as Record<string, unknown>;
      const nodeType = typeof node.type === "string" ? node.type : undefined;
      const nodeId = typeof node.id === "string" ? node.id : undefined;
      if (nodeType === "tab" && nodeId) {
        const tab = node.tab as Record<string, unknown> | undefined;
        const selected = typeof tab?.selected === "string" ? tab.selected : undefined;
        const options = Array.isArray(node.options) ? node.options : [];
        const firstOptionId = (() => {
          const first = options[0];
          if (!first || typeof first !== "object") return undefined;
          return typeof (first as Record<string, unknown>).id === "string"
            ? ((first as Record<string, unknown>).id as string)
            : undefined;
        })();
        defaults[nodeId] = selected ?? firstOptionId ?? "";
      }
      if (nodeId && node.defaultValue !== undefined) {
        defaults[nodeId] = node.defaultValue as FormValue;
      }
      if (nodeId && node.events && typeof node.events === "object") {
        Object.entries(node.events as Record<string, unknown>).forEach(([eventName, eventNode]) => {
          if (!eventNode || typeof eventNode !== "object") return;
          const eventDefault = (eventNode as Record<string, unknown>).default;
          if (eventDefault === undefined) return;
          const eventFieldId = eventName === "active" ? nodeId : `${nodeId}.${eventName}`;
          defaults[eventFieldId] = eventDefault as FormValue;
        });
      }
      collectFromNodeRows((node.rows as readonly unknown[] | undefined) ?? undefined);
      collectFromNodeRows((node.cols as readonly unknown[] | undefined) ?? undefined);
    });
  };

  const collectFromContainer = (container: FormContainerLike) => {
    container.fields?.forEach((field) => {
      if (field.defaultValue !== undefined) {
        defaults[field.id] = field.defaultValue;
      }
    });
    container.columns?.forEach(collectFromContainer);
    container.rows?.forEach((row) => {
      row.fields?.forEach((field) => {
        if (field.defaultValue !== undefined) {
          defaults[field.id] = field.defaultValue;
        }
      });
      row.columns?.forEach(collectFromContainer);
    });
    container.sections?.forEach(collectFromContainer);
    container.groups?.forEach(collectFromContainer);
  };

  config.tabs?.forEach(collectFromContainer);
  collectFromContainer(config);
  collectFromNodeRows((config as unknown as { rows?: readonly unknown[] }).rows);

  return defaults;
}
