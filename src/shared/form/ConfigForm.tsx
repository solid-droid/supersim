import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { IconButton } from "../DesignSystem/Button";
import { SimpleTable } from "../DesignSystem/Table";
import { resolveIcon } from "../components/overlay-kit/icon-registry";
import type {
  ConfigFormProps,
  FormCallbackMap,
  FormContainerLike,
  FormField,
  FormHeaderAction,
  FormTemplateMap,
  FormValue,
  FormValues,
} from "./types";
import { emitCallback } from "./utils";

type ConditionNode = {
  readonly fieldId: string;
  readonly equals?: FormValue;
  readonly notEquals?: FormValue;
  readonly clicked?: boolean;
  readonly active?: boolean;
};

type FlatNode = {
  readonly id?: string;
  readonly type?: string;
  readonly activeWhenField?: string;
  readonly align?: string;
  readonly fill?: boolean;
  readonly text?: string;
  readonly title?: string;
  readonly ellipsis?: boolean;
  readonly cursor?: string;
  readonly placeholder?: string;
  readonly defaultValue?: FormValue;
  readonly callbackId?: string;
  readonly events?: Record<string, { readonly default?: FormValue; readonly onClick?: FormValue }>;
  readonly button?: Record<string, unknown>;
  readonly content?: Record<string, unknown>;
  readonly tab?: Record<string, unknown>;
  readonly options?: readonly Record<string, unknown>[];
  readonly headers?: readonly Record<string, unknown>[];
  readonly rows?: readonly FlatNode[];
  readonly cols?: readonly FlatNode[];
  readonly condition?: ConditionNode | readonly ConditionNode[];
  readonly justify?: string;
  readonly gap?: string | number;
  readonly rowTemplate?: Record<string, unknown>;
  readonly width?: string | number;
  readonly height?: string | number;
  readonly maxHeight?: string | number;
  readonly minHeight?: string | number;
  readonly noScrollItems?: number;
};

function resolveEventFieldId(node: FlatNode, eventName: string): string | undefined {
  if (!node.id) return undefined;
  return eventName === "active" ? node.id : `${node.id}.${eventName}`;
}

function resolveRowJustify(justify: string | undefined): CSSProperties["justifyContent"] | undefined {
  if (!justify) return undefined;
  if (justify === "right" || justify === "end") return "flex-end";
  if (justify === "center") return "center";
  if (justify === "left" || justify === "start") return "flex-start";
  return undefined;
}

function valuesEqual(left: FormValue | undefined, right: FormValue | undefined): boolean {
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    return left.every((item, index) => item === right[index]);
  }
  return left === right;
}

function shouldPassCondition(condition: ConditionNode, values: FormValues): boolean {
  const actual = values[condition.fieldId];
  if (condition.active !== undefined) {
    return Boolean(actual) === condition.active;
  }
  if (condition.clicked !== undefined) {
    return Boolean(actual) === condition.clicked;
  }
  if (condition.equals !== undefined && !valuesEqual(actual, condition.equals)) return false;
  if (condition.notEquals !== undefined && valuesEqual(actual, condition.notEquals)) return false;
  return true;
}

function shouldRenderNode(node: FlatNode, values: FormValues): boolean {
  if (!node.condition) return true;
  const conditions = Array.isArray(node.condition) ? node.condition : [node.condition];
  return conditions.every((condition) => shouldPassCondition(condition, values));
}

function shouldRenderField(field: FormField, values: FormValues): boolean {
  if (field.hidden) return false;
  if (!field.showWhen) return true;
  const actual = values[field.showWhen.fieldId];
  if (field.showWhen.equals !== undefined && !valuesEqual(actual, field.showWhen.equals)) {
    return false;
  }
  if (field.showWhen.notEquals !== undefined && valuesEqual(actual, field.showWhen.notEquals)) {
    return false;
  }
  return true;
}

function shouldRenderHeaderAction(action: FormHeaderAction, values: FormValues): boolean {
  if (!action.showWhen) return true;
  const actual = values[action.showWhen.fieldId];
  if (action.showWhen.equals !== undefined && !valuesEqual(actual, action.showWhen.equals)) {
    return false;
  }
  if (action.showWhen.notEquals !== undefined && valuesEqual(actual, action.showWhen.notEquals)) {
    return false;
  }
  return true;
}

function normalizeButtonStyle(style: unknown): "primary" | "toggle" | "ghost" {
  if (style === "toggle" || style === "ghost") return style;
  return "primary";
}

function interpolateTemplate(text: string, rowData: Record<string, unknown>, index: number): string {
  return text.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_, rawKey: string) => {
    const key = rawKey.trim();
    if (key === "index") return String(index + 1);
    const value = rowData[key];
    return typeof value === "string" || typeof value === "number" ? String(value) : "";
  });
}

function resolveContentAlign(value: unknown): "left" | "center" | "right" | undefined {
  if (value === "left" || value === "center" || value === "right") return value;
  return undefined;
}

function extractNodeAlign(input: unknown): "left" | "center" | "right" | undefined {
  if (!input || typeof input !== "object") return undefined;
  const record = input as Record<string, unknown>;
  const direct = resolveContentAlign(record.align);
  if (direct) return direct;
  const nested = record.content;
  if (!nested || typeof nested !== "object") return undefined;
  return resolveContentAlign((nested as Record<string, unknown>).align);
}

function isFillHeight(value: unknown): boolean {
  return value === undefined || value === "fill" || value === "100%";
}

function renderFlatButtonNode(
  node: FlatNode,
  key: string,
  values: FormValues,
  onChange: (fieldId: string, value: FormValue) => void,
  callbacks: FormCallbackMap | undefined,
  callbackValue?: FormValue,
  rowData?: Record<string, unknown>,
  rowIndex?: number,
  options?: { readonly compactIcon?: boolean },
): ReactNode {
  const rawTitle = (node.button?.title as string) ?? node.id ?? "Action";
  const title =
    rowData && rawTitle.includes("{{")
      ? interpolateTemplate(rawTitle, rowData, rowIndex ?? 0)
      : rawTitle;
  const Icon = resolveIcon((node.button?.icon as string | undefined) ?? "circle");
  const buttonType = typeof node.button?.type === "string" ? node.button.type : "icon-button";
  const styleVariant = normalizeButtonStyle(node.button?.style);
  const active =
    rowData && typeof node.activeWhenField === "string"
      ? Boolean(rowData[node.activeWhenField])
      : node.id
        ? Boolean(values[node.id])
        : false;
  const trigger = () => {
    let appliedClickEvent = false;
    if (node.events) {
      Object.entries(node.events).forEach(([eventName, eventConfig]) => {
        if (eventConfig?.onClick === undefined) return;
        const fieldId = resolveEventFieldId(node, eventName);
        if (!fieldId) return;
        onChange(fieldId, eventConfig.onClick);
        appliedClickEvent = true;
      });
    }
    if (!appliedClickEvent && node.id) onChange(node.id, true);
    if (node.callbackId) emitCallback(node.callbackId, callbacks, "action", values, node.id, callbackValue);
  };

  if (buttonType === "text-button" || buttonType === "icon-text-button") {
    return (
      <button key={key} type="button" className={`world-builder-form__text-button world-builder-form__text-button--${styleVariant}`} onClick={trigger}>
        {buttonType === "icon-text-button" && (
          <span className="world-builder-form__text-button-icon" aria-hidden>
            <Icon size={14} strokeWidth={1.75} />
          </span>
        )}
        <span>{title}</span>
      </button>
    );
  }

  if (options?.compactIcon) {
    return (
      <button
        key={key}
        type="button"
        className={`world-builder-form__inline-icon-button world-builder-form__inline-icon-button--${styleVariant}${active ? " world-builder-form__inline-icon-button--active" : ""}`}
        aria-label={title}
        title={title}
        onClick={trigger}
      >
        <Icon size={14} strokeWidth={1.75} aria-hidden />
      </button>
    );
  }

  return <IconButton key={key} icon={Icon} label={title} styleVariant={styleVariant} active={active} onClick={trigger} />;
}

function renderField(
  field: FormField,
  values: FormValues,
  onChange: (fieldId: string, value: FormValue) => void,
  callbacks: FormCallbackMap | undefined,
  templates: FormTemplateMap | undefined,
): ReactNode {
  if (!shouldRenderField(field, values)) return null;

  const triggerCallback = (callbackId: string, fieldId?: string, value?: FormValue) => {
    emitCallback(callbackId, callbacks, "action", values, fieldId, value);
  };

  if (field.type === "template") {
    if (!field.templateId) {
      return (
        <div key={field.id} className="world-builder-form__template-missing">
          Missing templateId for field: {field.id}
        </div>
      );
    }
    const renderer = templates?.[field.templateId];
    if (!renderer) {
      return (
        <div key={field.id} className="world-builder-form__template-missing">
          Missing template renderer: {field.templateId}
        </div>
      );
    }
    return (
      <div key={field.id} className="world-builder-form__template">
        {renderer({ field, values, onChange, triggerCallback })}
      </div>
    );
  }

  const value = values[field.id];
  const hasLabel = Boolean(field.label?.trim());
  const isFullWidth = field.fullWidth || !hasLabel || field.width === "100%";
  const className = `world-builder-view__field${isFullWidth ? " world-builder-view__field--full-width" : ""}`;
  const controlStyle: CSSProperties = {
    width: field.width,
    maxWidth: field.maxWidth,
    minWidth: field.minWidth,
    height: field.height,
    maxHeight: field.maxHeight,
    minHeight: field.minHeight,
  };

  if (field.type === "list") {
    const listValue = Array.isArray(value) ? value : [];
    const listStyle: CSSProperties = { ...controlStyle };
    const autoFit = listStyle.maxHeight === undefined && field.noScrollItems === undefined;
    if (field.noScrollItems !== undefined && field.noScrollItems > 0 && listStyle.maxHeight === undefined) {
      listStyle.maxHeight = `${field.noScrollItems * 1.6}rem`;
      listStyle.overflowY = listValue.length > field.noScrollItems ? "auto" : "visible";
    } else if (autoFit) {
      listStyle.maxHeight = "100%";
      listStyle.overflowY = "auto";
    }
    return (
      <div key={field.id} className={`${className} world-builder-view__field--list${autoFit ? " world-builder-form__list-auto-fit" : ""}`}>
        {hasLabel && <span>{field.label}</span>}
        <ul className="world-builder-view__list" style={listStyle}>
          {listValue.length === 0 ? <li>No items</li> : listValue.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </div>
    );
  }

  if (field.type === "action") {
    return (
      <button
        key={field.id}
        type="button"
        className="world-builder-form__action"
        style={controlStyle}
        onClick={() => emitCallback(field.callbackId, callbacks, "action", values, field.id)}
      >
        {field.label ?? field.id}
      </button>
    );
  }

  if (field.type === "toggle") {
    return (
      <label key={field.id} className={className}>
        {hasLabel && <span>{field.label}</span>}
        <input
          type="checkbox"
          style={controlStyle}
          checked={Boolean(value)}
          onChange={(event) => {
            const next = event.currentTarget.checked;
            onChange(field.id, next);
            emitCallback(field.callbackId, callbacks, "fieldChange", values, field.id, next);
          }}
        />
      </label>
    );
  }

  if (field.type === "select") {
    return (
      <label key={field.id} className={className}>
        {hasLabel && <span>{field.label}</span>}
        <select
          style={controlStyle}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => {
            const next = event.currentTarget.value;
            onChange(field.id, next);
            emitCallback(field.callbackId, callbacks, "fieldChange", values, field.id, next);
          }}
        >
          {(field.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <label key={field.id} className={className}>
      {hasLabel && <span>{field.label}</span>}
      <input
        type={field.type === "number" ? "number" : "text"}
        value={
          field.type === "number"
            ? (typeof value === "number" ? value : 0)
            : typeof value === "string"
              ? value
              : ""
        }
        placeholder={field.placeholder}
        style={controlStyle}
        onChange={(event) => {
          const next = field.type === "number" ? Number(event.currentTarget.value || 0) : event.currentTarget.value;
          onChange(field.id, next);
          emitCallback(field.callbackId, callbacks, "fieldChange", values, field.id, next);
        }}
      />
    </label>
  );
}

function renderContainerChildren(
  container: FormContainerLike,
  values: FormValues,
  onChange: (fieldId: string, value: FormValue) => void,
  callbacks: FormCallbackMap | undefined,
  templates: FormTemplateMap | undefined,
): ReactNode[] {
  const parts: ReactNode[] = [];
  if (container.groups) {
    parts.push(
      ...container.groups.map((group) => (
        <section key={group.id} className="world-builder-form__group">
          {group.title && <h5>{group.title}</h5>}
          {renderContainerChildren(group, values, onChange, callbacks, templates)}
        </section>
      )),
    );
  }
  if (container.sections) {
    parts.push(
      ...container.sections.map((section) => (
        <section key={section.id} className="world-builder-form__section">
          {section.title && <h4>{section.title}</h4>}
          {renderContainerChildren(section, values, onChange, callbacks, templates)}
        </section>
      )),
    );
  }
  if (container.rows) {
    parts.push(
      ...container.rows.map((row) => (
        <div key={row.id} className="world-builder-form__row">
          {row.columns?.map((column) => (
            <div key={column.id} className="world-builder-form__column">
              {renderContainerChildren(column, values, onChange, callbacks, templates)}
            </div>
          ))}
          {row.fields?.map((field) => renderField(field, values, onChange, callbacks, templates))}
        </div>
      )),
    );
  }
  if (container.columns) {
    parts.push(
      ...container.columns.map((column) => (
        <div key={column.id} className="world-builder-form__column">
          {renderContainerChildren(column, values, onChange, callbacks, templates)}
        </div>
      )),
    );
  }
  if (container.fields) {
    parts.push(...container.fields.map((field) => renderField(field, values, onChange, callbacks, templates)));
  }
  return parts;
}

function renderFlatRows(
  rows: readonly FlatNode[],
  values: FormValues,
  onChange: (fieldId: string, value: FormValue) => void,
  callbacks: FormCallbackMap | undefined,
  templates: FormTemplateMap | undefined,
): ReactNode[] {
  return rows.flatMap((node, index) => {
    if (!shouldRenderNode(node, values)) return [];
    const key = node.id ?? `row-${index}`;
    if (node.rows) {
      const hasFillListChild = node.rows.some((child) => child.type === "list" && isFillHeight(child.height));
      const rowsStyle: CSSProperties = {
        display: "flex",
        flexDirection: "column",
        ...(hasFillListChild ? { flex: 1, minHeight: 0 } : {}),
        ...(node.gap !== undefined ? { gap: node.gap } : {}),
      };
      return (
        <div key={key} className="world-builder-form__rows-block" style={rowsStyle}>
          {renderFlatRows(node.rows, values, onChange, callbacks, templates)}
        </div>
      );
    }
    if (node.cols) {
      const compactColumns = node.justify !== undefined;
      const hasFillColumn = node.cols.some((col) => {
        const colNode = col as FlatNode;
        return colNode.fill === true || colNode.type === "spacer";
      });
      const rowStyle: CSSProperties = {
        justifyContent: resolveRowJustify(node.justify),
        ...(node.gap !== undefined ? { gap: node.gap } : {}),
      };
      return (
        <div key={key} className="world-builder-form__row" style={rowStyle}>
          {node.cols.map((col, colIndex) => (
            <div
              key={col.id ?? `${key}-col-${colIndex}`}
              className={`world-builder-form__column${
                ((col as FlatNode).fill === true || (col as FlatNode).type === "spacer")
                  ? " world-builder-form__column--fill"
                  : hasFillColumn || compactColumns
                    ? " world-builder-form__column--auto"
                    : ""
              }`}
            >
              {renderFlatRows([col], values, onChange, callbacks, templates)}
            </div>
          ))}
        </div>
      );
    }
    if (node.type === "label") {
      const text = node.text ?? "";
      const cursor = typeof node.cursor === "string" ? node.cursor : undefined;
      if (node.callbackId) {
        return (
          <button
            key={key}
            type="button"
            className="world-builder-form__label-button"
            style={cursor ? { cursor } : undefined}
            onClick={() => emitCallback(node.callbackId, callbacks, "action", values, node.id)}
          >
            {text}
          </button>
        );
      }
      return (
        <div key={key} className="world-builder-form__label" style={cursor ? { cursor } : undefined}>
          {text}
        </div>
      );
    }
    if (node.type === "spacer") {
      return <span key={key} className={`world-builder-form__spacer${node.fill ? " world-builder-form__spacer--fill" : ""}`} />;
    }
    if (node.type === "tab" && node.id) {
      const options = (node.options ?? []).filter((option: Record<string, unknown>) => typeof option.id === "string");
      return (
        <div key={key} className="world-builder-form__tabs">
          {options.map((option) => {
            const optionId = option.id as string;
            const active = values[node.id!] === optionId;
            return (
              <button
                key={optionId}
                type="button"
                className={`world-builder-form__tab${active ? " world-builder-form__tab--active" : ""}`}
                onClick={() => onChange(node.id!, optionId)}
              >
                {(option.title as string) ?? optionId}
              </button>
            );
          })}
        </div>
      );
    }
    if (node.type === "button") return renderFlatButtonNode(node, key, values, onChange, callbacks);
    if (node.type === "input-text" && node.id) {
      const raw = values[node.id];
      const value = typeof raw === "string" ? raw : "";
      return (
        <input
          key={key}
          className="world-builder-form__text-input"
          style={{ width: node.width }}
          value={value}
          placeholder={node.placeholder}
          onChange={(event) => onChange(node.id!, event.currentTarget.value)}
        />
      );
    }
    if (node.type === "select" && node.id) {
      const raw = values[node.id];
      const value = typeof raw === "string" ? raw : "";
      const options = Array.isArray(node.options) ? node.options : [];
      return (
        <select
          key={key}
          className="world-builder-form__text-input"
          style={{ width: node.width }}
          value={value}
          onChange={(event) => onChange(node.id!, event.currentTarget.value)}
        >
          {options.map((option, optionIndex) => {
            const optionRecord = option as Record<string, unknown>;
            const optionValue =
              typeof optionRecord.id === "string"
                ? optionRecord.id
                : typeof optionRecord.value === "string"
                  ? optionRecord.value
                  : `option-${optionIndex}`;
            const optionLabel =
              typeof optionRecord.title === "string"
                ? optionRecord.title
                : typeof optionRecord.label === "string"
                  ? optionRecord.label
                  : optionValue;
            return (
              <option key={optionValue} value={optionValue}>
                {optionLabel}
              </option>
            );
          })}
        </select>
      );
    }
    if (node.type === "list" && node.id) {
      const listValue = values[node.id];
      const items = Array.isArray(listValue) ? listValue : [];
      const noScrollHeight =
        node.noScrollItems !== undefined && node.noScrollItems > 0 ? `${node.noScrollItems * 2.4}rem` : undefined;
      const heightMode = node.height === "auto" ? "auto" : isFillHeight(node.height) ? "fill" : "custom";
      const resolvedHeight = heightMode === "fill" ? "100%" : heightMode === "custom" ? node.height : undefined;
      const resolvedMaxHeight = node.maxHeight ?? noScrollHeight ?? (heightMode === "auto" || heightMode === "fill" ? "100%" : undefined);
      const resolvedMinHeight = node.minHeight;
      const autoFit = heightMode === "fill";
      const rowTemplateCols = Array.isArray(node.rowTemplate?.cols) ? (node.rowTemplate.cols as readonly Record<string, unknown>[]) : [];
      const headers = Array.isArray(node.headers) ? node.headers : [];
      const shouldScroll = resolvedMaxHeight !== undefined || resolvedHeight !== undefined;

      if (headers.length > 0 || rowTemplateCols.length > 0) {
        const headerTitles = headers.map((header) => ((header.title as string) ?? ""));
        const columnWidths = rowTemplateCols.map((col, index) => {
          const headerWidth = headers[index] && typeof (headers[index] as Record<string, unknown>).width !== "undefined"
            ? ((headers[index] as Record<string, unknown>).width as string | number | undefined)
            : undefined;
          const colNode = col as FlatNode;
          return headerWidth ?? colNode.width;
        });
        const columnAligns = rowTemplateCols.map((col, index) => {
          const headerAlign = headers[index] ? extractNodeAlign(headers[index]) : undefined;
          const colNode = col as FlatNode;
          const colAlign = extractNodeAlign(colNode);
          return headerAlign ?? colAlign;
        });
        const tableRows = items.map((item, itemIndex) => {
          const rowData =
            typeof item === "string" || typeof item === "number"
              ? ({ name: item, value: item } as Record<string, unknown>)
              : typeof item === "object" && item
                ? (item as Record<string, unknown>)
                : ({ value: String(item) } as Record<string, unknown>);

          return rowTemplateCols.map((col, colIndex) => {
            const colNode = col as FlatNode;
            const cellAlign = columnAligns[colIndex] ?? "left";
            if (Array.isArray(colNode.cols)) {
              const children = colNode.cols.map((child, childIndex) => {
                const childNode = child as FlatNode;
                if (childNode.type === "label") {
                  const rawText = typeof childNode.text === "string" ? childNode.text : "{{value}}";
                  return (
                    <span key={`${key}-${itemIndex}-${colIndex}-${childIndex}`}>
                      {interpolateTemplate(rawText, rowData, itemIndex)}
                    </span>
                  );
                }
                if (childNode.type === "button") {
                  return renderFlatButtonNode(
                    childNode,
                    `${key}-${itemIndex}-${colIndex}-${childIndex}`,
                    values,
                    onChange,
                    callbacks,
                    itemIndex,
                    rowData,
                    itemIndex,
                    { compactIcon: true },
                  );
                }
                if (childNode.type === "spacer") {
                  return (
                    <span
                      key={`${key}-${itemIndex}-${colIndex}-${childIndex}`}
                      className={`world-builder-form__spacer${childNode.fill ? " world-builder-form__spacer--fill" : ""}`}
                    />
                  );
                }
                return null;
              });
              return <span className={`world-builder-form__table-cell world-builder-form__table-cell--${cellAlign}`}>{children}</span>;
            }
            if (colNode.type === "label") {
              const rawText = typeof colNode.text === "string" ? colNode.text : "{{value}}";
              const text = interpolateTemplate(rawText, rowData, itemIndex);
              const rawTitle = typeof colNode.title === "string" ? colNode.title : undefined;
              const title = rawTitle ? interpolateTemplate(rawTitle, rowData, itemIndex) : undefined;
              const cursor = typeof colNode.cursor === "string" ? colNode.cursor : undefined;
              const clickable = Boolean(colNode.callbackId);
              if (colNode.ellipsis || title !== undefined || clickable || cursor !== undefined) {
                const content = (
                  <span className="world-builder-form__table-cell-text world-builder-form__table-cell-text--ellipsis" title={title ?? text}>
                    {text}
                  </span>
                );
                if (clickable) {
                  return (
                    <button
                      type="button"
                      className="world-builder-form__table-cell-button"
                      style={cursor ? { cursor } : { cursor: "pointer" }}
                      title={title ?? text}
                      onClick={() => emitCallback(colNode.callbackId, callbacks, "action", values, colNode.id, itemIndex)}
                    >
                      {content}
                    </button>
                  );
                }
                return (
                  <span className="world-builder-form__table-cell-text world-builder-form__table-cell-text--ellipsis" title={title ?? text} style={cursor ? { cursor } : undefined}>
                    {text}
                  </span>
                );
              }
              return text;
            }
            if (colNode.type === "button") {
              return (
                <span className={`world-builder-form__table-action-cell world-builder-form__table-action-cell--${cellAlign}`}>
                  {renderFlatButtonNode(
                    colNode,
                    `${key}-${itemIndex}-${colIndex}`,
                    values,
                    onChange,
                    callbacks,
                    itemIndex,
                    rowData,
                    itemIndex,
                    {
                      compactIcon: true,
                    },
                  )}
                </span>
              );
            }
            return "";
          });
        });

        return (
          <div
            key={key}
            className={`world-builder-form__table-wrap${autoFit ? " world-builder-form__list-auto-fit" : ""}`}
            style={{
              maxHeight: resolvedMaxHeight,
              minHeight: resolvedMinHeight,
              ...(resolvedHeight !== undefined ? { height: resolvedHeight } : {}),
            }}
          >
            <SimpleTable
              headers={headerTitles}
              rows={tableRows}
              columnWidths={columnWidths}
              columnAligns={columnAligns}
            />
          </div>
        );
      }
      return (
        <ul
          key={key}
          className={`world-builder-view__list${autoFit ? " world-builder-form__list-auto-fit" : ""}`}
          style={{
            maxHeight: resolvedMaxHeight,
            minHeight: resolvedMinHeight,
            ...(resolvedHeight !== undefined ? { height: resolvedHeight } : {}),
            overflowY: shouldScroll ? "auto" : "visible",
          }}
        >
          {items.length === 0 ? <li>No items</li> : items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      );
    }
    if (node.type === "template") {
      const templateId = (node as unknown as { templateId?: string }).templateId;
      const renderer = templateId ? templates?.[templateId] : undefined;
      if (!templateId || !renderer) {
        return (
          <div key={key} className="world-builder-form__template-missing">
            Missing template renderer: {templateId ?? "undefined"}
          </div>
        );
      }
      return (
        <div key={key} className="world-builder-form__template">
          {renderer({
            field: { id: node.id ?? key, type: "template", templateId },
            values,
            onChange,
            triggerCallback: (callbackId, fieldId, value) => emitCallback(callbackId, callbacks, "action", values, fieldId, value),
          })}
        </div>
      );
    }
    return [];
  });
}

export function ConfigForm({ config, values, onChange, callbacks, templates }: ConfigFormProps) {
  const rowsCandidate = (config as unknown as { rows?: readonly FlatNode[] }).rows;
  const isFlatRowsLayout = Array.isArray(rowsCandidate) && rowsCandidate.some((row) => row.type !== undefined || row.cols !== undefined);

  useEffect(() => {
    if (!isFlatRowsLayout || !rowsCandidate) return;
    const tabs = rowsCandidate.filter((row) => row.type === "tab" && typeof row.id === "string");
    tabs.forEach((tabNode) => {
      const current = values[tabNode.id!];
      if (current !== undefined) return;
      const selected = typeof tabNode.tab?.selected === "string" ? tabNode.tab.selected : undefined;
      const tabOptions = Array.isArray(tabNode.options) ? (tabNode.options as readonly Record<string, unknown>[]) : [];
      const firstOption = tabOptions.find((option: Record<string, unknown>) => typeof option.id === "string");
      onChange(tabNode.id!, selected ?? ((firstOption?.id as string | undefined) ?? ""));
    });
  }, [isFlatRowsLayout, onChange, rowsCandidate, values]);

  const tabs = config.tabs ?? [];
  const [activeTabId, setActiveTabId] = useState<string | undefined>(tabs[0]?.id);

  useEffect(() => {
    if (!tabs.length) {
      setActiveTabId(undefined);
      return;
    }
    if (!activeTabId || !tabs.some((tab) => tab.id === activeTabId)) {
      setActiveTabId(tabs[0]?.id);
    }
  }, [activeTabId, tabs]);

  const activeTab = useMemo(() => tabs.find((tab) => tab.id === activeTabId), [activeTabId, tabs]);
  const visibleHeaderActions = useMemo(() => {
    const tabActions = activeTab?.headerActions ?? [];
    const globalActions = config.headerActions ?? [];
    return [...tabActions, ...globalActions].filter((action) => shouldRenderHeaderAction(action, values));
  }, [activeTab, config.headerActions, values]);

  return (
    <section className="world-builder-view">
      {config.title && !isFlatRowsLayout && <h3>{config.title}</h3>}
      {isFlatRowsLayout ? (
        <div className="world-builder-view__form">
          {renderFlatRows(rowsCandidate ?? [], values, onChange, callbacks, templates)}
        </div>
      ) : (
        <>
          {config.title && <h3>{config.title}</h3>}
          {tabs.length > 0 && (
            <div className="world-builder-form__tabs-bar">
              <div className="world-builder-form__tabs">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`world-builder-form__tab${tab.id === activeTabId ? " world-builder-form__tab--active" : ""}`}
                    onClick={() => setActiveTabId(tab.id)}
                  >
                    {tab.title}
                  </button>
                ))}
              </div>
              {visibleHeaderActions.length > 0 && (
                <div className="world-builder-form__header-actions">
                  {visibleHeaderActions.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      className="world-builder-form__action"
                      onClick={() => emitCallback(action.callbackId, callbacks, "action", values, action.id)}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="world-builder-view__form">
            {renderContainerChildren(activeTab ?? config, values, onChange, callbacks, templates)}
          </div>
        </>
      )}
    </section>
  );
}
