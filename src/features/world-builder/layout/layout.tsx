import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { IconButton, type BaseButtonConfig } from "../../../shared/DesignSystem/Button";
import {
  collectFormDefaults,
  createFormConfigFromSettings,
  type FormCallbackMap,
  type FormTemplateMap,
  type FormValue,
} from "../../../shared/form/form";
import { ConfigForm } from "../../../shared/form/ConfigForm";
import { resolveIcon } from "../../../shared/components/overlay-kit/icon-registry";
import { MoreSettingsPopover } from "../../../shared/components/more-settings/MoreSettingsPopover";
import {
  addSource,
  getLoadedItems,
  getSources,
  type LoadedItem,
  removeSourceAt,
  setSources,
  setLoadedItems,
  type SourceEntry,
  type SourcePathType,
  useLoadedItems,
  useSources,
} from "../../../shared/stores";
import {
  CollectionView,
  getCollectionPopoverConfig,
  getCollectionSettingsButtons,
} from "../components/CollectionView/collection";
import { HistoryView, getHistoryPopoverConfig, getHistorySettingsButtons } from "../components/HistoryView/history";
import { BrushTunablesPopover, type BrushTunableField, type BrushTunableOption } from "../components/BrushTunablesPopover";
import {
  setWorldBuilderActiveTool,
  setWorldBuilderInspect,
  setWorldBuilderTunables,
} from "../runtime/scene-state";
import { addSettingHistory, clearHistory, redoHistory, undoHistory } from "../runtime/history-state";
import { setStrokeParams, useStrokeState } from "../runtime/stroke-state";
import { loadCatalogBrushes, resolveBrushId } from "../runtime/public-brush-runtime";
import type { ViewConfig, ViewSetting, ViewSettingButton, ViewValues } from "../components/types";
import configJson from "./config.json";

type BarDirection = "right-left" | "left-right" | "top-bottom" | "bottom-top";

interface ButtonVisualConfig extends BaseButtonConfig {
  readonly icon: string;
}

interface LayoutButtonConfig {
  readonly id: string;
  readonly position: number;
  readonly hidden?: boolean;
  readonly dynamic?: boolean;
  readonly button: ButtonVisualConfig;
}

interface LayoutBarConfig {
  readonly id: string;
  readonly dir: BarDirection;
  readonly maxWidth?: string;
  readonly maxHeight?: string;
  readonly width?: string;
  readonly height?: string;
  readonly startPosition: Readonly<Record<string, string>>;
  readonly gap: string;
  readonly buttons: readonly LayoutButtonConfig[];
}

interface LayoutPanelConfig {
  readonly startPosition: Readonly<Record<string, string>>;
  readonly width?: string | number;
  readonly maxWidth?: string | number;
  readonly minWidth?: string | number;
  readonly height?: string | number;
  readonly maxHeight?: string | number;
  readonly minHeight?: string | number;
}

interface LayoutConfig {
  readonly bars: readonly LayoutBarConfig[];
  readonly workspaceTools?: {
    readonly immutableCount?: number;
    readonly maxExtraPinned?: number;
  };
  readonly panel?: LayoutPanelConfig;
  readonly CustomToolSettingsPopover?: {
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
    readonly script?: {
      readonly height?: string | number;
      readonly minHeight?: string | number;
      readonly maxHeight?: string | number;
    };
  };
}

interface DynamicContext {
  readonly selectedTopButtonId?: string | undefined;
  readonly selectedToolId?: string | undefined;
  readonly favouriteSettings: ReadonlySet<string>;
}

type DynamicSettingsLoader = (context: DynamicContext) => readonly ViewSetting[];
type CatalogBrushEntry = Readonly<Record<string, unknown>>;
type BrushTunableRecord = Readonly<Record<string, unknown>>;

interface ParsedCollectionSetting {
  readonly key: string;
  readonly icon: string;
  readonly title: string;
  readonly fields: readonly ParsedCollectionField[];
}

interface ParsedCollectionField {
  readonly key: string;
  readonly label: string;
  readonly kind: "bool" | "int" | "float" | "number" | "color" | "enum" | "string";
  readonly defaultValue?: FormValue;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: string;
  readonly description?: string;
  readonly options?: readonly BrushTunableOption[];
}

interface CollectionToolProfile {
  readonly toolIcon?: string;
  readonly settings: readonly ParsedCollectionSetting[];
}

interface CatalogToolEntry {
  readonly item: LoadedItem;
  readonly profile?: CollectionToolProfile;
}

interface CatalogLoadResult {
  readonly entries: readonly CatalogToolEntry[];
  readonly catalogVersion?: string;
  readonly catalogName?: string;
}

interface BrushSettingPopover {
  readonly title: string;
  readonly fields: readonly BrushTunableField[];
}
interface SettingsOverflowState {
  readonly hasOverflow: boolean;
  readonly visibleSettings: readonly ViewSettingButton[];
  readonly overflowSettings: readonly ViewSettingButton[];
}

const layoutConfig = configJson as LayoutConfig;

const toolCatalog: readonly ViewSettingButton[] = [];

const viewRegistry: Readonly<Record<string, { readonly popover: ViewConfig; readonly settingsButtons: readonly ViewSettingButton[] }>> =
  {
    "brushes-components": {
      popover: getCollectionPopoverConfig(),
      settingsButtons: getCollectionSettingsButtons(),
    },
    history: {
      popover: getHistoryPopoverConfig(),
      settingsButtons: getHistorySettingsButtons(),
    },
  };

const settingsCatalog: Readonly<Record<string, readonly ViewSettingButton[]>> = {};

const popoverCallbackRegistry: Readonly<Record<string, DynamicSettingsLoader>> = {
  "history:load-more": () => [{ id: "history.advanced", label: "Advanced", type: "toggle", defaultValue: false }],
};
const DEFAULT_FAVORITE_SETTINGS_COUNT = 4;
const MAX_FAVORITE_SETTINGS = 4;
const DEFAULT_IMMUTABLE_WORKSPACE_TOOLS = 3;
const DEFAULT_MAX_EXTRA_PINNED_TOOLS = 5;
const COLLECTION_TOOL_ID_PREFIX = "collection-tool:";
const TEMP_COLLECTION_TOOL_ID = `${COLLECTION_TOOL_ID_PREFIX}temporary`;
const workspaceToolConfig = {
  immutableCount: layoutConfig.workspaceTools?.immutableCount ?? DEFAULT_IMMUTABLE_WORKSPACE_TOOLS,
  maxExtraPinned: layoutConfig.workspaceTools?.maxExtraPinned ?? DEFAULT_MAX_EXTRA_PINNED_TOOLS,
} as const;

function toCollectionToolId(item: LoadedItem): string {
  const source = item.sourceKey ?? "global";
  const path = item.path ?? "";
  return `${COLLECTION_TOOL_ID_PREFIX}${source}|${item.kind}|${item.name}|${path}`.toLowerCase();
}

function toolIconFromLoadedItem(item: LoadedItem): string {
  if (typeof item.icon === "string" && item.icon.trim().length > 0) return item.icon;
  const normalizedKind = item.kind.toLowerCase();
  if (normalizedKind.includes("component")) return "boxes";
  if (normalizedKind.includes("brush")) return "brush";
  return "boxes";
}

function mapLoadedItemToToolButton(item: LoadedItem): ViewSettingButton {
  return {
    id: toCollectionToolId(item),
    icon: toolIconFromLoadedItem(item),
    title: item.name,
    style: "toggle",
  };
}

function loadDynamicTools(baseTools: readonly ViewSettingButton[], extraTools: readonly ViewSettingButton[]): readonly ViewSettingButton[] {
  return [...baseTools, ...extraTools];
}

interface TemporaryCollectionToolState {
  readonly actualToolId: string;
  readonly button: ViewSettingButton;
}

function loadDynamicSettings(context: DynamicContext, collectionToolSettings: Readonly<Record<string, readonly ViewSettingButton[]>>): readonly ViewSettingButton[] {
  const selectedTopButton = context.selectedTopButtonId ? viewRegistry[context.selectedTopButtonId] : undefined;
  if (selectedTopButton) return selectedTopButton.settingsButtons;
  if (!context.selectedToolId) return [];
  return collectionToolSettings[context.selectedToolId] ?? settingsCatalog[context.selectedToolId] ?? [];
}

function barClassName(bar: LayoutBarConfig): string {
  if (bar.id === "tools") return "world-builder-layout__tools";
  if (bar.id === "settings") return "world-builder-layout__settings";
  return "world-builder-layout__tools";
}

function barStyle(bar: LayoutBarConfig): CSSProperties {
  const flexDirection: CSSProperties["flexDirection"] =
    bar.dir === "right-left"
      ? "row-reverse"
      : bar.dir === "left-right"
        ? "row"
        : bar.dir === "bottom-top"
          ? "column-reverse"
          : "column";

  return {
    ...bar.startPosition,
    maxWidth: bar.maxWidth,
    maxHeight: bar.maxHeight,
    width: bar.width,
    height: bar.height,
    gap: bar.gap,
    display: "flex",
    flexDirection,
  };
}

function panelStyle(panel: LayoutPanelConfig | undefined, popover: ViewConfig | undefined): CSSProperties | undefined {
  if (!panel && !popover) return undefined;
  return {
    ...(panel?.startPosition ?? {}),
    top: popover?.top ?? panel?.startPosition.top,
    right: popover?.right ?? panel?.startPosition.right,
    bottom: popover?.bottom ?? panel?.startPosition.bottom,
    left: popover?.left ?? panel?.startPosition.left,
    width: popover?.width ?? panel?.width,
    maxWidth: popover?.maxWidth ?? panel?.maxWidth,
    minWidth: popover?.minWidth ?? panel?.minWidth,
    height: popover?.height ?? panel?.height,
    maxHeight: popover?.maxHeight ?? panel?.maxHeight,
    minHeight: popover?.minHeight ?? panel?.minHeight,
  };
}

function sortByPosition(buttons: readonly LayoutButtonConfig[]): LayoutButtonConfig[] {
  return [...buttons].sort((a, b) => a.position - b.position);
}

function isToolButtonId(id: string): boolean {
  return id.startsWith("tool.") || id.startsWith(COLLECTION_TOOL_ID_PREFIX);
}

function isCollectionToolId(id: string): boolean {
  return id.startsWith(COLLECTION_TOOL_ID_PREFIX);
}

function isToggleStyle(style: BaseButtonConfig["style"]): boolean {
  return style === "toggle";
}

function getSettingsOverflowState(settings: readonly ViewSettingButton[], forceMoreButton: boolean): SettingsOverflowState {
  const settingsBar = layoutConfig.bars.find((bar) => bar.id === "settings");
  if (!settingsBar) {
    return { hasOverflow: false, visibleSettings: settings, overflowSettings: [] };
  }
  const dynamicSlots = sortByPosition(settingsBar.buttons).filter((button) => button.dynamic);
  const hasMoreSlot = dynamicSlots.some((slot) => slot.id === "moreSettings");
  if (!hasMoreSlot) {
    return { hasOverflow: false, visibleSettings: settings.slice(0, dynamicSlots.length), overflowSettings: [] };
  }
  const maxVisibleWithoutOverflow = Math.max(dynamicSlots.length - 1, 0);
  const shouldUseMoreButton = forceMoreButton || settings.length > dynamicSlots.length;
  if (!shouldUseMoreButton) {
    return { hasOverflow: false, visibleSettings: settings, overflowSettings: [] };
  }
  return {
    hasOverflow: true,
    visibleSettings: settings.slice(0, maxVisibleWithoutOverflow),
    overflowSettings: settings.slice(maxVisibleWithoutOverflow),
  };
}

function hasPopoverFor(buttonId: string): boolean {
  return Boolean(viewRegistry[buttonId]);
}

function normalizeInputPath(pathInput: string): string {
  return pathInput.trim().replace(/\\/g, "/");
}

function toPublicRelativePath(pathInput: string): string | undefined {
  const normalized = normalizeInputPath(pathInput);
  const marker = "/public/";
  const index = normalized.toLowerCase().indexOf(marker);
  if (index < 0) return undefined;
  const suffix = normalized.slice(index + marker.length);
  return suffix.startsWith("/") ? suffix : `/${suffix}`;
}

function resolveSourceUrl(pathInput: string, pathType: SourcePathType): string {
  const normalized = normalizeInputPath(pathInput);
  if (normalized.length === 0) return normalized;
  if (pathType === "remote") return normalized;
  const publicPath = toPublicRelativePath(normalized);
  if (publicPath) return publicPath;
  if (normalized.startsWith("/")) return normalized;
  return `/${normalized}`;
}

function sourceNameFromPath(pathInput: string): string {
  const normalized = normalizeInputPath(pathInput);
  const segments = normalized.split("/").filter((segment) => segment.length > 0);
  return segments[segments.length - 1] ?? normalized;
}

function sourceKeyFor(pathInput: string, pathType: SourcePathType): string {
  return `${pathType}:${normalizeInputPath(pathInput).toLowerCase()}`;
}

function settingTitleFromKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\w/, (match) => match.toUpperCase());
}

function numberFromUnknown(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function toParsedFieldFromTunable(key: string, tunable: BrushTunableRecord): ParsedCollectionField {
  const typeRaw = typeof tunable.type === "string" ? tunable.type.toLowerCase() : "string";
  const min = numberFromUnknown(tunable.min);
  const max = numberFromUnknown(tunable.max);
  const step = numberFromUnknown(tunable.step);
  const base: Omit<ParsedCollectionField, "kind"> = {
    key,
    label: settingTitleFromKey(key),
    ...(tunable.default !== undefined ? { defaultValue: tunable.default as FormValue } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(step !== undefined ? { step } : {}),
    ...(typeof tunable.unit === "string" && tunable.unit.trim().length > 0 ? { unit: tunable.unit.trim() } : {}),
    ...(typeof tunable.description === "string" && tunable.description.trim().length > 0 ? { description: tunable.description.trim() } : {}),
  };
  if (typeRaw === "bool" || typeRaw === "boolean") {
    return { ...base, kind: "bool" };
  }
  if (typeRaw === "enum") {
    const optionsRaw = Array.isArray(tunable.options) ? tunable.options : [];
    const options = optionsRaw
      .map((option) => (typeof option === "string" || typeof option === "number" ? String(option) : ""))
      .filter((option) => option.length > 0)
      .map((option) => ({ value: option, label: settingTitleFromKey(option) }));
    return { ...base, kind: "enum", ...(options.length > 0 ? { options } : {}) };
  }
  if (typeRaw === "color" || typeRaw === "colour") {
    return { ...base, kind: "color" };
  }
  if (typeRaw === "int" || typeRaw === "integer") return { ...base, kind: "int" };
  if (typeRaw === "float") return { ...base, kind: "float" };
  if (typeRaw === "number") return { ...base, kind: "number" };
  return { ...base, kind: "string" };
}

function settingIconFallback(groupName: string, index: number): string {
  const normalized = groupName.toLowerCase();
  if (normalized.includes("transform")) return "move-3d";
  if (normalized.includes("palette") || normalized.includes("color") || normalized.includes("colour")) return "palette";
  if (normalized.includes("appearance") || normalized.includes("style")) return "wrench";
  if (normalized.includes("access") || normalized.includes("security")) return "shield-check";
  if (normalized.includes("network")) return "wifi";
  if (normalized.includes("message")) return "message-square";
  return index % 2 === 0 ? "sliders-horizontal" : "settings2";
}

function parseCollectionToolProfile(brush: unknown): CollectionToolProfile | undefined {
  if (!brush || typeof brush !== "object") return undefined;
  const brushRecord = brush as Record<string, unknown>;
  const tunablesRaw = brushRecord.tunables;
  const tunables = tunablesRaw && typeof tunablesRaw === "object" ? (tunablesRaw as Record<string, BrushTunableRecord>) : {};
  const settingsRaw = Array.isArray(brushRecord.settings) ? brushRecord.settings : [];
  const settings = settingsRaw
    .map((settingEntry, index): ParsedCollectionSetting | undefined => {
      if (!settingEntry || typeof settingEntry !== "object") return undefined;
      const settingRecord = settingEntry as Record<string, unknown>;
      const groupLabelRaw = settingRecord.Group;
      const groupLabel =
        typeof groupLabelRaw === "string" && groupLabelRaw.trim().length > 0 ? groupLabelRaw.trim() : `Settings ${index + 1}`;
      const key = groupLabel
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      const iconRaw = settingRecord.icon;
      const icon =
        typeof iconRaw === "string" && iconRaw.trim().length > 0 ? iconRaw.trim() : settingIconFallback(groupLabel, index);
      const options = Array.isArray(settingRecord.options) ? settingRecord.options : [];
      const settingKeys = options.flatMap((option) => {
        if (!option || typeof option !== "object") return [];
        const optionData = (option as Record<string, unknown>).data;
        if (!Array.isArray(optionData)) return [];
        return optionData.filter((value): value is string => typeof value === "string" && value.trim().length > 0);
      });
      const uniqueSettingKeys = Array.from(new Set(settingKeys));
      const resolvedFields: readonly ParsedCollectionField[] = uniqueSettingKeys
        .map((settingKey) => {
          const tunable = tunables[settingKey];
          if (!tunable) return undefined;
          return toParsedFieldFromTunable(settingKey, tunable);
        })
        .filter((setting): setting is ParsedCollectionField => Boolean(setting));
      if (resolvedFields.length === 0) return undefined;
      return {
        key: key.length > 0 ? key : `settings-${index + 1}`,
        icon,
        title: groupLabel,
        fields: resolvedFields,
      } satisfies ParsedCollectionSetting;
    })
    .filter((entry): entry is ParsedCollectionSetting => entry !== undefined);
  const toolIconRaw = brushRecord.icon;
  const toolIcon = typeof toolIconRaw === "string" && toolIconRaw.trim().length > 0 ? toolIconRaw.trim() : undefined;
  if (!toolIcon && settings.length === 0) return undefined;
  return { ...(toolIcon ? { toolIcon } : {}), settings };
}

async function mapCatalogToLoadedItems(catalog: unknown, resolvedCatalogUrl: string): Promise<CatalogLoadResult> {
  const brushes = (catalog as { brushes?: readonly CatalogBrushEntry[] }).brushes;
  const catalogNameRaw = (catalog as { name?: unknown }).name;
  const catalogName = typeof catalogNameRaw === "string" ? catalogNameRaw.trim() : undefined;
  const catalogVersionRaw = (catalog as { version?: unknown }).version;
  const catalogVersion =
    typeof catalogVersionRaw === "string" || typeof catalogVersionRaw === "number" ? String(catalogVersionRaw) : undefined;
  if (!Array.isArray(brushes)) return { entries: [], ...(catalogVersion ? { catalogVersion } : {}), ...(catalogName ? { catalogName } : {}) };
  const runtimeBrushes = await loadCatalogBrushes(resolvedCatalogUrl, brushes);
  const entries = brushes.map((entry, index) => {
    const runtime = runtimeBrushes[index];
    const profile = parseCollectionToolProfile(runtime?.data);
    const label = typeof entry.label === "string" ? entry.label : undefined;
    const path = typeof entry.path === "string" ? entry.path : undefined;
    const group = typeof entry.group === "string" ? entry.group : undefined;
    const versionRaw = entry.version;
    const version = typeof versionRaw === "string" || typeof versionRaw === "number" ? String(versionRaw) : undefined;
    const pathTypeRaw = entry.pathType;
    const pathType = pathTypeRaw === "relative" || pathTypeRaw === "full" || pathTypeRaw === "remote" ? pathTypeRaw : "relative";
      if (runtime?.error) console.error(`Failed to load brush ${label ?? path ?? index}: ${runtime.error}`);
      return {
        item: {
          name: label ?? path ?? `Tool ${index + 1}`,
          kind: runtime?.error ? "Load error" : group ?? "Brush",
          ...(path ? { path } : {}),
          ...(version ? { version } : {}),
          ...(profile?.toolIcon ? { icon: profile.toolIcon } : {}),
          ...(runtime?.profile ? { runtimeId: runtime.id } : {}),
          ...(runtime?.profile?.fills ? { isFiller: true } : {}),
          ...(runtime?.error ? { error: runtime.error } : {}),
          pathType,
        },
        ...(profile ? { profile } : {}),
      } satisfies CatalogToolEntry;
    });
  return { entries, ...(catalogVersion ? { catalogVersion } : {}), ...(catalogName ? { catalogName } : {}) };
}

async function loadCatalogFromSource(sourcePath: string, pathType: SourcePathType): Promise<CatalogLoadResult> {
  const resolvedUrl = resolveSourceUrl(sourcePath, pathType);
  const response = await fetch(resolvedUrl, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Failed to load catalog from ${resolvedUrl} (${response.status})`);
  }
  const catalog = await response.json();
  const loaded = await mapCatalogToLoadedItems(catalog, resolvedUrl);
  if (loaded.entries.length === 0) {
    throw new Error(`Catalog at ${resolvedUrl} has no brushes array entries`);
  }
  return loaded;
}

function upsertSourceItems(current: readonly LoadedItem[], sourceKey: string, incoming: readonly LoadedItem[]): readonly LoadedItem[] {
  const withoutSource = current.filter((entry) => entry.sourceKey !== sourceKey);
  return [...withoutSource, ...incoming];
}

function prefixedCollectionSettingId(toolId: string, settingKey: string): string {
  return `setting.${toolId}::${settingKey}`;
}

function buildCollectionProfilesByToolId(
  entries: readonly CatalogToolEntry[],
  sourceKey: string,
): {
  readonly items: readonly LoadedItem[];
  readonly settingsByToolId: Readonly<Record<string, readonly ViewSettingButton[]>>;
  readonly popoversBySettingId: Readonly<Record<string, BrushSettingPopover>>;
} {
  const items: LoadedItem[] = [];
  const settingsByToolId: Record<string, readonly ViewSettingButton[]> = {};
  const popoversBySettingId: Record<string, BrushSettingPopover> = {};
  entries.forEach((entry) => {
    const itemWithSource: LoadedItem = { ...entry.item, sourceKey };
    items.push(itemWithSource);
    if (!entry.profile) return;
    const toolId = toCollectionToolId(itemWithSource);
    const settingButtons = entry.profile.settings.map((setting) => {
      const settingId = prefixedCollectionSettingId(toolId, setting.key);
      popoversBySettingId[settingId] = {
        title: setting.title,
        fields: setting.fields.map((field) => ({
          id: `${settingId}::${field.key}`,
          key: field.key,
          label: field.label,
          kind: field.kind,
          ...(field.defaultValue !== undefined ? { defaultValue: field.defaultValue } : {}),
          ...(field.min !== undefined ? { min: field.min } : {}),
          ...(field.max !== undefined ? { max: field.max } : {}),
          ...(field.step !== undefined ? { step: field.step } : {}),
          ...(field.unit ? { unit: field.unit } : {}),
          ...(field.description ? { description: field.description } : {}),
          ...(field.options ? { options: field.options } : {}),
        })),
      };
      return {
        id: settingId,
        icon: setting.icon,
        title: setting.title,
        style: "toggle",
      } satisfies ViewSettingButton;
    });
    settingsByToolId[toolId] = settingButtons;
  });
  return { items, settingsByToolId, popoversBySettingId };
}

async function loadAllSources(
  sources: readonly SourceEntry[],
  currentItems: readonly LoadedItem[],
): Promise<{
  readonly loaded: readonly LoadedItem[];
  readonly updatedSources: readonly SourceEntry[];
  readonly settingsByToolId: Readonly<Record<string, readonly ViewSettingButton[]>>;
  readonly popoversBySettingId: Readonly<Record<string, BrushSettingPopover>>;
}> {
  const updatedSources: SourceEntry[] = [...sources];
  const loadedBySource: Array<readonly LoadedItem[]> = sources.map(() => []);
  const settingsByToolId: Record<string, readonly ViewSettingButton[]> = {};
  const popoversBySettingId: Record<string, BrushSettingPopover> = {};
  const results = await Promise.allSettled(
    sources.map(async (source, index) => {
      const sourceKey = sourceKeyFor(source.path, source.pathType);
      const loadedSource = await loadCatalogFromSource(source.path, source.pathType);
      const updatedSource: SourceEntry = {
        ...source,
        ...(loadedSource.catalogName ? { name: loadedSource.catalogName } : {}),
        ...(loadedSource.catalogVersion ? { catalogVersion: loadedSource.catalogVersion } : {}),
      };
      const parsedProfiles = buildCollectionProfilesByToolId(loadedSource.entries, sourceKey);
      const nextItems = parsedProfiles.items;
      return { index, updatedSource, nextItems, parsedProfiles };
    }),
  );
  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      updatedSources[result.value.index] = result.value.updatedSource;
      loadedBySource[result.value.index] = result.value.nextItems;
      Object.assign(settingsByToolId, result.value.parsedProfiles.settingsByToolId);
      Object.assign(popoversBySettingId, result.value.parsedProfiles.popoversBySettingId);
      return;
    }
    console.error(`Failed to refresh source ${sources[index]?.path ?? index}`, result.reason);
    const source = sources[index];
    if (!source) return;
    const sourceKey = sourceKeyFor(source.path, source.pathType);
    loadedBySource[index] = currentItems.filter((item) => item.sourceKey === sourceKey);
  });
  const loaded = loadedBySource.flat();
  return { loaded, updatedSources, settingsByToolId, popoversBySettingId };
}

function collectionQueryValue(value: FormValue | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function filterCollectionResults(items: readonly LoadedItem[], queryValue: FormValue | undefined): readonly LoadedItem[] {
  const query = collectionQueryValue(queryValue);
  const drawable = items.filter((item) => !item.isFiller);
  if (query.length === 0) return drawable;
  return drawable.filter((item) =>
    [item.name, item.kind, item.path, item.version, item.pathType]
      .filter((part): part is string => typeof part === "string" && part.length > 0)
      .some((part) => part.toLowerCase().includes(query)),
  );
}

function toCollectionResultsView(items: readonly LoadedItem[], queryValue: FormValue | undefined, pinnedToolIds: readonly string[]): readonly LoadedItem[] {
  const pinnedSet = new Set(pinnedToolIds);
  return filterCollectionResults(items, queryValue).map((item) => ({
    ...item,
    isPinned: pinnedSet.has(toCollectionToolId(item)),
  }));
}

function initialPopoverValues(popovers: Readonly<Record<string, { readonly popover: ViewConfig }>>): ViewValues {
  const values: Record<string, FormValue> = {};
  for (const popover of Object.values(popovers)) {
    if (!popover?.popover) continue;
    const formConfig = popover.popover.form ?? createFormConfigFromSettings(popover.popover.title, popover.popover.settings);
    const defaults = collectFormDefaults(formConfig);
    Object.assign(values, defaults);
  }
  return values;
}

function collectBrushPopoverDefaults(popovers: Readonly<Record<string, BrushSettingPopover>>): Readonly<Record<string, FormValue>> {
  const defaults: Record<string, FormValue> = {};
  Object.values(popovers).forEach((popover) => {
    popover.fields.forEach((field) => {
      if (field.defaultValue !== undefined) defaults[field.id] = field.defaultValue;
    });
  });
  return defaults;
}

export function WorldBuilderLayout() {
  const strokeState = useStrokeState();
  const selectedStroke = strokeState.strokes.find((stroke) => stroke.uid === strokeState.selectedUids.at(-1));
  const sources = useSources();
  const loadedItems = useLoadedItems();
  const [toolsVisible, setToolsVisible] = useState(true);
  const [selectedTopButtonId, setSelectedTopButtonId] = useState<string | undefined>();
  const [selectedToolId, setSelectedToolId] = useState<string | undefined>();
  const [selectedSettingId, setSelectedSettingId] = useState<string | undefined>();
  const [activeSettingPopoverId, setActiveSettingPopoverId] = useState<string | undefined>();
  const [favouriteSettings, setFavouriteSettings] = useState<ReadonlySet<string>>(new Set());
  const [pinnedCollectionToolIds, setPinnedCollectionToolIds] = useState<readonly string[]>([]);
  const [temporaryCollectionTool, setTemporaryCollectionTool] = useState<TemporaryCollectionToolState | undefined>();
  const [collectionToolSettings, setCollectionToolSettings] = useState<Readonly<Record<string, readonly ViewSettingButton[]>>>({});
  const [collectionSettingPopovers, setCollectionSettingPopovers] = useState<Readonly<Record<string, BrushSettingPopover>>>({});
  const [toggleState, setToggleState] = useState<Record<string, boolean>>({});
  const [settingsOverflowOpen, setSettingsOverflowOpen] = useState(false);
  const [popoverValues, setPopoverValues] = useState<ViewValues>(() => ({
    ...initialPopoverValues(viewRegistry),
    "collection.sourceList": sources,
    "collection.results": loadedItems,
    "collection.sourcePathType": "local",
  }));
  const bootstrappedCollectionProfiles = useRef(false);

  useEffect(() => {
    setPopoverValues((current) => ({
      ...current,
      "collection.sourceList": sources,
    }));
  }, [sources]);

  useEffect(() => {
    setPopoverValues((current) => ({
      ...current,
      "collection.results": toCollectionResultsView(loadedItems, current["collection.query"], pinnedCollectionToolIds),
    }));
  }, [loadedItems, pinnedCollectionToolIds]);

  useEffect(() => {
    const defaults = collectBrushPopoverDefaults(collectionSettingPopovers);
    if (Object.keys(defaults).length === 0) return;
    setPopoverValues((current) => {
      let changed = false;
      const next: Record<string, FormValue> = { ...current };
      Object.entries(defaults).forEach(([fieldId, defaultValue]) => {
        if (next[fieldId] !== undefined) return;
        next[fieldId] = defaultValue;
        changed = true;
      });
      return changed ? next : current;
    });
  }, [collectionSettingPopovers]);

  useEffect(() => {
    if (bootstrappedCollectionProfiles.current) return;
    if (sources.length === 0) {
      bootstrappedCollectionProfiles.current = true;
      return;
    }
    bootstrappedCollectionProfiles.current = true;
    void loadAllSources(sources, getLoadedItems())
      .then(({ loaded, updatedSources, settingsByToolId, popoversBySettingId }) => {
        setSources(updatedSources);
        setCollectionToolSettings((current) => ({ ...current, ...settingsByToolId }));
        setCollectionSettingPopovers((current) => ({ ...current, ...popoversBySettingId }));
        const nextResults = setLoadedItems(loaded);
        setPopoverValues((state) => ({
          ...state,
          "collection.sourceList": updatedSources,
          "collection.results": toCollectionResultsView(nextResults, state["collection.query"], pinnedCollectionToolIds),
        }));
      })
      .catch((error: unknown) => {
        bootstrappedCollectionProfiles.current = false;
        console.error("Failed to bootstrap collection profiles", error);
      });
  }, [pinnedCollectionToolIds, sources]);

  const effectiveSelectedToolId = useMemo(
    () => (selectedToolId === TEMP_COLLECTION_TOOL_ID ? temporaryCollectionTool?.actualToolId : selectedToolId),
    [selectedToolId, temporaryCollectionTool],
  );
  const inspectedTool = selectedTopButtonId === "inspect" && selectedStroke
    ? loadedItems.find((item) => resolveBrushId({ ...item, id: toCollectionToolId(item) }) === selectedStroke.family)
    : undefined;
  const settingsToolId = inspectedTool ? toCollectionToolId(inspectedTool) : effectiveSelectedToolId;
  const settingsFamily = loadedItems.find((item) => toCollectionToolId(item) === settingsToolId);
  const editingStroke = selectedStroke && settingsFamily
    && selectedStroke.family === resolveBrushId({ ...settingsFamily, id: settingsToolId ?? "" }) ? selectedStroke : undefined;

  const context: DynamicContext = useMemo(
    () => ({ selectedTopButtonId, selectedToolId: settingsToolId, favouriteSettings }),
    [selectedTopButtonId, settingsToolId, favouriteSettings],
  );

  const immutableWorkspaceTools = useMemo(
    () => toolCatalog.slice(0, Math.max(0, workspaceToolConfig.immutableCount)),
    [],
  );
  const collectionToolButtons = useMemo(
    () => loadedItems.map(mapLoadedItemToToolButton),
    [loadedItems],
  );
  const collectionToolItemMap = useMemo(
    () => new Map(loadedItems.map((item) => [toCollectionToolId(item), item])),
    [loadedItems],
  );
  const collectionToolButtonMap = useMemo(() => new Map(collectionToolButtons.map((tool) => [tool.id, tool])), [collectionToolButtons]);
  const pinnedCollectionTools = useMemo(
    () =>
      pinnedCollectionToolIds
        .map((toolId) => collectionToolButtonMap.get(toolId))
        .filter((tool): tool is ViewSettingButton => Boolean(tool))
        .slice(0, workspaceToolConfig.maxExtraPinned),
    [collectionToolButtonMap, pinnedCollectionToolIds],
  );
  const temporaryCollectionToolButton = useMemo(() => {
    if (!temporaryCollectionTool) return undefined;
    if (pinnedCollectionToolIds.includes(temporaryCollectionTool.actualToolId)) return undefined;
    return temporaryCollectionTool.button;
  }, [pinnedCollectionToolIds, temporaryCollectionTool]);
  const dynamicTools = useMemo(
    () =>
      loadDynamicTools(
        immutableWorkspaceTools,
        [
          ...pinnedCollectionTools,
          ...(temporaryCollectionToolButton ? [temporaryCollectionToolButton] : []),
        ],
      ),
    [immutableWorkspaceTools, pinnedCollectionTools, temporaryCollectionToolButton],
  );
  const dynamicSettings = useMemo(() => loadDynamicSettings(context, collectionToolSettings), [collectionToolSettings, context]);
  const pinnedSettings = useMemo(
    () => dynamicSettings.filter((setting) => favouriteSettings.has(setting.id)),
    [dynamicSettings, favouriteSettings],
  );
  const hasUnpinnedSettings = useMemo(
    () => dynamicSettings.some((setting) => !favouriteSettings.has(setting.id)),
    [dynamicSettings, favouriteSettings],
  );
  const initializedFavoriteScopes = useRef<Set<string>>(new Set());
  const settingsScopeKey = useMemo(
    () => (selectedTopButtonId && !isToolButtonId(selectedTopButtonId) && selectedTopButtonId !== "inspect"
      ? `top:${selectedTopButtonId}` : `tool:${settingsToolId ?? "none"}`),
    [selectedTopButtonId, settingsToolId],
  );
  const settingsOverflow = useMemo(
    () => getSettingsOverflowState(pinnedSettings, hasUnpinnedSettings),
    [pinnedSettings, hasUnpinnedSettings],
  );
  const activeUnpinnedSettingFromMore = useMemo(() => {
    if (!activeSettingPopoverId) return undefined;
    if (favouriteSettings.has(activeSettingPopoverId)) return undefined;
    return dynamicSettings.find((setting) => setting.id === activeSettingPopoverId);
  }, [activeSettingPopoverId, dynamicSettings, favouriteSettings]);

  useEffect(() => {
    setPinnedCollectionToolIds((current) => current.filter((toolId) => collectionToolButtonMap.has(toolId)));
  }, [collectionToolButtonMap]);

  useEffect(() => {
    if (!temporaryCollectionTool) return;
    if (!pinnedCollectionToolIds.includes(temporaryCollectionTool.actualToolId)) return;
    setTemporaryCollectionTool(undefined);
  }, [pinnedCollectionToolIds, temporaryCollectionTool]);

  useEffect(() => {
    if (!selectedToolId || !isCollectionToolId(selectedToolId)) return;
    if (selectedToolId === TEMP_COLLECTION_TOOL_ID) return;
    const isStillPinned = pinnedCollectionTools.some((tool) => tool.id === selectedToolId);
    if (isStillPinned) return;
    setSelectedToolId(immutableWorkspaceTools[0]?.id);
  }, [immutableWorkspaceTools, pinnedCollectionTools, selectedToolId]);

  useEffect(() => {
    if (dynamicSettings.length === 0) return;
    if (initializedFavoriteScopes.current.has(settingsScopeKey)) return;
    const initialFavoriteCount = Math.min(DEFAULT_FAVORITE_SETTINGS_COUNT, MAX_FAVORITE_SETTINGS, dynamicSettings.length);
    setFavouriteSettings((current) => {
      const next = new Set(current);
      dynamicSettings.slice(0, initialFavoriteCount).forEach((setting) => next.add(setting.id));
      return next;
    });
    initializedFavoriteScopes.current.add(settingsScopeKey);
  }, [dynamicSettings, settingsScopeKey]);

  useEffect(() => {
    if (!settingsOverflow.hasOverflow || !toolsVisible) {
      setSettingsOverflowOpen(false);
    }
  }, [settingsOverflow.hasOverflow, toolsVisible]);

  const bars = useMemo(() => {
    return layoutConfig.bars.map((bar) => {
      const sorted = sortByPosition(bar.buttons);
      const dynamicSlots = sorted.filter((button) => button.dynamic);
      const staticButtons = sorted.filter((button) => !button.dynamic);
      const source = bar.id === "tools" ? dynamicTools : pinnedSettings;
      let settingsVisibleIndex = 0;
      const mappedDynamic = dynamicSlots.map((slot) => {
        if (bar.id === "settings" && settingsOverflow.hasOverflow && slot.id === "moreSettings") {
          const showActiveMoreSettingIcon = Boolean(activeUnpinnedSettingFromMore) && !settingsOverflowOpen;
          return {
            ...slot,
            id: "setting.__more__",
            hidden: false,
            button: {
              ...slot.button,
              icon: showActiveMoreSettingIcon ? (activeUnpinnedSettingFromMore?.icon ?? "ellipsis") : "ellipsis",
              title: showActiveMoreSettingIcon ? (activeUnpinnedSettingFromMore?.title ?? "More") : "More",
              style: "toggle",
              on: settingsOverflowOpen || showActiveMoreSettingIcon,
            },
          } satisfies LayoutButtonConfig;
        }
        const item =
          bar.id === "settings" && settingsOverflow.hasOverflow ? settingsOverflow.visibleSettings[settingsVisibleIndex++] : source[settingsVisibleIndex++];
        if (!item) return slot;
        return {
          ...slot,
          id: item.id,
          hidden: false,
          button: {
            ...slot.button,
            icon: item.icon,
            title: item.title,
            style: item.style ?? slot.button.style,
            on:
              bar.id === "tools"
                ? selectedToolId === item.id
                : isToggleStyle(item.style ?? slot.button.style)
                  ? selectedSettingId === item.id
                  : false,
          },
        } satisfies LayoutButtonConfig;
      });
      return {
        ...bar,
        buttons: sortByPosition([...staticButtons, ...mappedDynamic]),
      };
    });
  }, [activeUnpinnedSettingFromMore, dynamicTools, pinnedSettings, selectedSettingId, selectedToolId, settingsOverflow.hasOverflow, settingsOverflow.visibleSettings, settingsOverflowOpen]);

  const activePopoverId = useMemo(() => {
    if (settingsOverflowOpen) return undefined;
    if (activeSettingPopoverId && (hasPopoverFor(activeSettingPopoverId) || collectionSettingPopovers[activeSettingPopoverId])) {
      return activeSettingPopoverId;
    }
    if (selectedTopButtonId && !isToolButtonId(selectedTopButtonId) && hasPopoverFor(selectedTopButtonId)) return selectedTopButtonId;
    if (effectiveSelectedToolId && hasPopoverFor(effectiveSelectedToolId)) return effectiveSelectedToolId;
    return undefined;
  }, [activeSettingPopoverId, collectionSettingPopovers, effectiveSelectedToolId, selectedTopButtonId, settingsOverflowOpen]);

  const activeBrushPopover = useMemo(
    () => (activePopoverId ? collectionSettingPopovers[activePopoverId] : undefined),
    [activePopoverId, collectionSettingPopovers],
  );
  const brushPopoverValues = useMemo(() => {
    if (!editingStroke || !activeBrushPopover) return popoverValues;
    const values: Record<string, FormValue> = { ...popoverValues };
    activeBrushPopover.fields.forEach((field) => {
      const value = editingStroke.params[field.key];
      values[field.id] = typeof value === "string" || typeof value === "number" || typeof value === "boolean"
        ? value : field.defaultValue ?? "";
    });
    return values;
  }, [activeBrushPopover, editingStroke, popoverValues]);

  const activePopover = useMemo(() => {
    if (!activePopoverId) return undefined;
    if (collectionSettingPopovers[activePopoverId]) return undefined;
    const base = viewRegistry[activePopoverId]?.popover;
    if (!base) return undefined;
    const callbackSettings = base.callbackId ? popoverCallbackRegistry[base.callbackId]?.(context) ?? [] : [];
    const baseSettings = base.settings ?? [];
    return {
      ...base,
      settings: [...baseSettings, ...callbackSettings],
    } as ViewConfig;
  }, [activePopoverId, collectionSettingPopovers, context]);
  const activePopoverFormConfig = useMemo(() => {
    if (!activePopover) return undefined;
    return activePopover.form ?? createFormConfigFromSettings(activePopover.title, activePopover.settings);
  }, [activePopover]);
  const isMorePanelActive = toolsVisible && settingsOverflowOpen;

  useEffect(() => {
    setWorldBuilderInspect(selectedTopButtonId === "inspect");
  }, [selectedTopButtonId]);

  useEffect(() => {
    if (!effectiveSelectedToolId || !isCollectionToolId(effectiveSelectedToolId)) {
      setWorldBuilderActiveTool(undefined);
      return;
    }
    const selectedItem = collectionToolItemMap.get(effectiveSelectedToolId);
    if (!selectedItem) {
      setWorldBuilderActiveTool(undefined);
      return;
    }
    setWorldBuilderActiveTool({
      id: effectiveSelectedToolId,
      name: selectedItem.name,
      ...(selectedItem.path ? { path: selectedItem.path } : {}),
      ...(selectedItem.kind ? { kind: selectedItem.kind } : {}),
      ...(selectedItem.runtimeId ? { runtimeId: selectedItem.runtimeId } : {}),
    });
  }, [collectionToolItemMap, effectiveSelectedToolId]);

  useEffect(() => {
    const tunables: Record<string, FormValue> = {};
    (collectionToolSettings[effectiveSelectedToolId ?? ""] ?? []).forEach((setting) => {
      collectionSettingPopovers[setting.id]?.fields.forEach((field) => {
        const currentValue = popoverValues[field.id];
        tunables[field.key] = currentValue !== undefined ? currentValue : (field.defaultValue ?? "");
      });
    });
    setWorldBuilderTunables(tunables);
  }, [collectionSettingPopovers, collectionToolSettings, effectiveSelectedToolId, popoverValues]);

  const selectSetting = (setting: ViewSettingButton, options?: { readonly keepMoreOpenOnDirectUse?: boolean }) => {
    if (setting.id === "setting.history.undo" || setting.id === "setting.history.redo" || setting.id === "setting.history.clear") {
      if (setting.id === "setting.history.undo") undoHistory();
      else if (setting.id === "setting.history.redo") redoHistory();
      else clearHistory();
      setSettingsOverflowOpen(false);
      return;
    }
    const opensPopover = hasPopoverFor(setting.id) || Boolean(collectionSettingPopovers[setting.id]);
    setActiveSettingPopoverId(opensPopover ? setting.id : undefined);
    if (setting.style && isToggleStyle(setting.style)) {
      setSelectedSettingId(setting.id);
    } else {
      setSelectedSettingId(undefined);
    }
    if (opensPopover || !options?.keepMoreOpenOnDirectUse) {
      setSettingsOverflowOpen(false);
    }
  };

  const toggleSettingFavorite = (settingId: string) => {
    setFavouriteSettings((current) => {
      const next = new Set(current);
      if (next.has(settingId)) {
        next.delete(settingId);
      } else {
        const currentFavoriteCount = dynamicSettings.filter((setting) => next.has(setting.id)).length;
        if (currentFavoriteCount >= MAX_FAVORITE_SETTINGS) {
          return current;
        }
        next.add(settingId);
      }
      return next;
    });
  };

  const toggleCollectionToolPinned = (toolId: string) => {
    setPinnedCollectionToolIds((current) => {
      const exists = current.includes(toolId);
      if (exists) return current.filter((id) => id !== toolId);
      if (current.length >= workspaceToolConfig.maxExtraPinned) return current;
      return [...current, toolId];
    });
  };

  const handleToggleToolsVisibility = () => {
    setToolsVisible((current) => {
      if (current) {
        setSettingsOverflowOpen(false);
      }
      return !current;
    });
  };

  const onButtonClick = (barId: string, button: LayoutButtonConfig) => {
    if (button.id === "hideShow") {
      handleToggleToolsVisibility();
      return;
    }
    if (barId === "tools") {
      const canToggleOff = isToggleStyle(button.button.style);
      const nextTopSelection = canToggleOff && selectedTopButtonId === button.id ? undefined : button.id;
      setSelectedTopButtonId(nextTopSelection);
      setActiveSettingPopoverId(undefined);
      setSettingsOverflowOpen(false);
      if (!nextTopSelection) {
        setSelectedToolId(undefined);
        setSelectedSettingId(undefined);
        return;
      }
      if (isToolButtonId(nextTopSelection)) {
        setSelectedToolId(nextTopSelection);
        setSelectedSettingId(undefined);
      } else {
        setSelectedToolId(undefined);
        setSelectedSettingId(undefined);
      }
      return;
    }
    if (barId === "settings" && button.id.startsWith("setting.")) {
      if (button.id === "setting.__more__") {
        if (activeUnpinnedSettingFromMore && !settingsOverflowOpen) {
          setActiveSettingPopoverId(undefined);
          setSelectedSettingId(undefined);
          return;
        }
        setSettingsOverflowOpen((current) => !current);
        return;
      }
      const matchedSetting = dynamicSettings.find((setting) => setting.id === button.id);
      if (matchedSetting) {
        if (matchedSetting.id === "setting.history.clear") {
          clearHistory();
          setSettingsOverflowOpen(false);
          return;
        }
        const isAlreadyActive =
          selectedSettingId === matchedSetting.id ||
          activeSettingPopoverId === matchedSetting.id;
        if (isAlreadyActive && isToggleStyle(matchedSetting.style ?? button.button.style)) {
          setActiveSettingPopoverId(undefined);
          setSelectedSettingId(undefined);
          setSettingsOverflowOpen(false);
          return;
        }
        selectSetting(matchedSetting);
      } else {
        const canOpenPopover = hasPopoverFor(button.id) || collectionSettingPopovers[button.id];
        const isAlreadyActive = selectedSettingId === button.id || activeSettingPopoverId === button.id;
        if (isAlreadyActive && isToggleStyle(button.button.style)) {
          setActiveSettingPopoverId(undefined);
          setSelectedSettingId(undefined);
          setSettingsOverflowOpen(false);
          return;
        }
        setActiveSettingPopoverId(canOpenPopover ? button.id : undefined);
        if (isToggleStyle(button.button.style)) {
          setSelectedSettingId(button.id);
        } else {
          setSelectedSettingId(undefined);
        }
        setSettingsOverflowOpen(false);
      }
      return;
    }
    setToggleState((current) => ({
      ...current,
      [button.id]: !current[button.id],
    }));
  };

  const onPopoverChange = (id: string, value: FormValue) => {
    const dynamicFieldSeparator = "::";
    const separatorIndex = id.lastIndexOf(dynamicFieldSeparator);
    if (separatorIndex >= 0 && separatorIndex < id.length - dynamicFieldSeparator.length) {
      const tunableKey = id.slice(separatorIndex + dynamicFieldSeparator.length);
      if (tunableKey.length > 0) {
        if (editingStroke) {
          setStrokeParams(editingStroke.uid, { [tunableKey]: value });
          return;
        }
        const fields = (collectionToolSettings[settingsToolId ?? ""] ?? [])
          .flatMap((setting) => collectionSettingPopovers[setting.id]?.fields ?? [])
          .filter((field) => field.key === tunableKey);
        const previous = Object.fromEntries(fields.map((field) => [field.id, popoverValues[field.id] ?? field.defaultValue ?? ""]));
        if (fields.length > 0 && fields.every((field) => Object.is(previous[field.id], value))) return;
        const next = Object.fromEntries(fields.map((field) => [field.id, value]));
        const apply = (values: Readonly<Record<string, FormValue>>) => {
          setPopoverValues((current) => ({ ...current, ...values }));
        };
        apply(next);
        addSettingHistory(`${settingsFamily?.name ?? "Brush"}.${tunableKey}`, value,
          () => apply(previous), () => apply(next));
        return;
      }
    }
    setPopoverValues((current) => ({
      ...current,
      [id]: value,
      ...(id === "collection.query" ? { "collection.results": toCollectionResultsView(loadedItems, value, pinnedCollectionToolIds) } : {}),
    }));
  };

  const formCallbacks: FormCallbackMap = {
    "history:load-more": ({ values }) => {
      const current = values["collection.results"];
      if (Array.isArray(current) && current.length > 0) return;
      const fallback = setLoadedItems([
        { name: "Terrain Brush", kind: "Brush" },
        { name: "Rock Cluster", kind: "Component" },
        { name: "Path Spline", kind: "Component" },
      ]);
      setPopoverValues((state) => ({
        ...state,
        "collection.results": toCollectionResultsView(fallback, state["collection.query"], pinnedCollectionToolIds),
      }));
    },
    "collection:select-tool": ({ value, values }) => {
      if (typeof value !== "number") return;
      const rows = values["collection.results"];
      if (!Array.isArray(rows)) return;
      const row = rows[value];
      if (!row || typeof row !== "object") return;
      const selected = row as LoadedItem;
      if (selected.error || !selected.runtimeId) return;
      const toolId = toCollectionToolId(selected);
      if (!pinnedCollectionToolIds.includes(toolId)) {
        setTemporaryCollectionTool({
          actualToolId: toolId,
          button: {
            ...mapLoadedItemToToolButton(selected),
            id: TEMP_COLLECTION_TOOL_ID,
          },
        });
        setSelectedTopButtonId(TEMP_COLLECTION_TOOL_ID);
        setSelectedToolId(TEMP_COLLECTION_TOOL_ID);
      } else {
        setSelectedTopButtonId(toolId);
        setSelectedToolId(toolId);
      }
      setActiveSettingPopoverId(undefined);
      setSelectedSettingId(undefined);
      setSettingsOverflowOpen(false);
    },
    "collection:favorite-tool": ({ value, values }) => {
      if (typeof value !== "number") return;
      const rows = values["collection.results"];
      if (!Array.isArray(rows)) return;
      const row = rows[value];
      if (!row || typeof row !== "object") return;
      const selected = row as LoadedItem;
      if (selected.error || !selected.runtimeId) return;
      const toolId = toCollectionToolId(selected);
      toggleCollectionToolPinned(toolId);
    },
    "collection:refresh": () => {
      const sources = getSources();
      if (sources.length === 0) {
        const current = getLoadedItems();
        setPopoverValues((state) => ({
          ...state,
          "collection.results": toCollectionResultsView(current, state["collection.query"], pinnedCollectionToolIds),
        }));
        return;
      }
      void loadAllSources(sources, getLoadedItems())
        .then(({ loaded, updatedSources, settingsByToolId, popoversBySettingId }) => {
          setSources(updatedSources);
          setCollectionToolSettings((current) => ({ ...current, ...settingsByToolId }));
          setCollectionSettingPopovers((current) => ({ ...current, ...popoversBySettingId }));
          const nextResults = setLoadedItems(loaded);
          setPopoverValues((state) => ({
            ...state,
            "collection.sourceList": updatedSources,
            "collection.results": toCollectionResultsView(nextResults, state["collection.query"], pinnedCollectionToolIds),
          }));
        })
        .catch((error: unknown) => {
          console.error("Failed to refresh sources", error);
        });
    },
    "collection:add-source": () => {
      setPopoverValues((state) => ({
        ...state,
        "collection.addSourceButton": true,
        "collection.editSourceIndex": "",
        "collection.sourceInput": "",
        "collection.sourcePathType": typeof state["collection.sourcePathType"] === "string" ? state["collection.sourcePathType"] : "local",
      }));
    },
    "collection:edit-source": ({ value }) => {
      if (typeof value !== "number") return;
      const sources = getSources();
      const source = sources[value];
      if (!source) return;
      setPopoverValues((state) => ({
        ...state,
        "collection.addSourceButton": true,
        "collection.editSourceIndex": value,
        "collection.sourceInput": source.path,
        "collection.sourcePathType": source.pathType,
      }));
    },
    "collection:save-source": ({ values }) => {
      const sourceInput = typeof values["collection.sourceInput"] === "string" ? values["collection.sourceInput"].trim() : "";
      const pathTypeRaw = values["collection.sourcePathType"];
      const pathType: SourcePathType = pathTypeRaw === "remote" ? "remote" : "local";
      if (sourceInput.length === 0) return;
      const editSourceIndexRaw = values["collection.editSourceIndex"];
      const editSourceIndex = typeof editSourceIndexRaw === "number" ? editSourceIndexRaw : -1;
      const currentSources = getSources();
      const editingExisting = editSourceIndex >= 0 && editSourceIndex < currentSources.length;

      if (editingExisting) {
        const previousSource = currentSources[editSourceIndex];
        if (!previousSource) return;
        const oldSourceKey = sourceKeyFor(previousSource.path, previousSource.pathType);
        const updatedSourceBase: SourceEntry = {
          name: sourceNameFromPath(sourceInput),
          path: sourceInput,
          pathType,
        };
        const nextSources = currentSources.map((source, index) => (index === editSourceIndex ? updatedSourceBase : source));
        const currentResults = getLoadedItems();
        const removedOldResults = currentResults.filter((item) => item.sourceKey !== oldSourceKey);
        setSources(nextSources);
        setLoadedItems(removedOldResults);

        const newSourceKey = sourceKeyFor(sourceInput, pathType);
        void loadCatalogFromSource(sourceInput, pathType)
          .then((loaded) => {
            const nextSourcesWithVersion = nextSources.map((source, index) =>
              index === editSourceIndex
                ? {
                    ...source,
                    ...(loaded.catalogName ? { name: loaded.catalogName } : {}),
                    ...(loaded.catalogVersion ? { catalogVersion: loaded.catalogVersion } : {}),
                  }
                : source,
            );
            setSources(nextSourcesWithVersion);
            const parsedProfiles = buildCollectionProfilesByToolId(loaded.entries, newSourceKey);
            setCollectionToolSettings((current) => {
              const next = Object.fromEntries(
                Object.entries(current).filter(([toolId]) => !toolId.startsWith(`${COLLECTION_TOOL_ID_PREFIX}${newSourceKey}|`)),
              );
              return { ...next, ...parsedProfiles.settingsByToolId };
            });
            setCollectionSettingPopovers((current) => {
              const next = Object.fromEntries(
                Object.entries(current).filter(([settingId]) => !settingId.startsWith(`setting.${COLLECTION_TOOL_ID_PREFIX}${newSourceKey}|`)),
              );
              return { ...next, ...parsedProfiles.popoversBySettingId };
            });
            const merged = upsertSourceItems(getLoadedItems(), newSourceKey, parsedProfiles.items);
            setLoadedItems(merged);
            setPopoverValues((state) => ({
              ...state,
              "collection.sourceList": nextSourcesWithVersion,
              "collection.results": toCollectionResultsView(merged, state["collection.query"], pinnedCollectionToolIds),
              "collection.addSourceButton": false,
              "collection.editSourceIndex": "",
              "collection.sourceInput": "",
            }));
          })
          .catch((error: unknown) => {
            console.error("Failed to load edited source catalog", error);
            const sourcePrefix = `${COLLECTION_TOOL_ID_PREFIX}${newSourceKey}|`;
            setCollectionToolSettings((current) => Object.fromEntries(Object.entries(current).filter(([toolId]) => !toolId.startsWith(sourcePrefix))));
            setCollectionSettingPopovers((current) =>
              Object.fromEntries(Object.entries(current).filter(([settingId]) => !settingId.startsWith(`setting.${sourcePrefix}`))),
            );
            const withoutEditedSource = setLoadedItems(getLoadedItems().filter((item) => item.sourceKey !== newSourceKey));
            setPopoverValues((state) => ({
              ...state,
              "collection.sourceList": nextSources,
              "collection.results": toCollectionResultsView(withoutEditedSource, state["collection.query"], pinnedCollectionToolIds),
              "collection.addSourceButton": false,
              "collection.editSourceIndex": "",
              "collection.sourceInput": "",
            }));
          });
        return;
      }

      const entry: SourceEntry = {
        name: sourceNameFromPath(sourceInput),
        path: sourceInput,
        pathType,
      };
      const nextSources = addSource(entry);
      const sourceKey = sourceKeyFor(sourceInput, pathType);

      void loadCatalogFromSource(sourceInput, pathType)
        .then((loaded) => {
          const nextSourcesWithVersion = nextSources.map((source) =>
            source.path === sourceInput && source.pathType === pathType
              ? {
                  ...source,
                  ...(loaded.catalogName ? { name: loaded.catalogName } : {}),
                  ...(loaded.catalogVersion ? { catalogVersion: loaded.catalogVersion } : {}),
                }
              : source,
          );
          setSources(nextSourcesWithVersion);
          const parsedProfiles = buildCollectionProfilesByToolId(loaded.entries, sourceKey);
          setCollectionToolSettings((current) => ({ ...current, ...parsedProfiles.settingsByToolId }));
          setCollectionSettingPopovers((current) => ({ ...current, ...parsedProfiles.popoversBySettingId }));
          const merged = upsertSourceItems(getLoadedItems(), sourceKey, parsedProfiles.items);
          setLoadedItems(merged);
          setPopoverValues((state) => ({
            ...state,
            "collection.sourceList": nextSourcesWithVersion,
            "collection.results": toCollectionResultsView(merged, state["collection.query"], pinnedCollectionToolIds),
            "collection.addSourceButton": false,
            "collection.editSourceIndex": "",
            "collection.sourceInput": "",
          }));
        })
        .catch((error: unknown) => {
          console.error("Failed to load source catalog", error);
          const sourcePrefix = `${COLLECTION_TOOL_ID_PREFIX}${sourceKey}|`;
          setCollectionToolSettings((current) => Object.fromEntries(Object.entries(current).filter(([toolId]) => !toolId.startsWith(sourcePrefix))));
          setCollectionSettingPopovers((current) =>
            Object.fromEntries(Object.entries(current).filter(([settingId]) => !settingId.startsWith(`setting.${sourcePrefix}`))),
          );
          setPopoverValues((state) => ({
            ...state,
            "collection.sourceList": nextSources,
          }));
        });
    },
    "collection:cancel-source": () => {
      setPopoverValues((state) => ({
        ...state,
        "collection.addSourceButton": false,
        "collection.editSourceIndex": "",
        "collection.sourceInput": "",
      }));
    },
    "collection:remove-source": ({ value }) => {
      if (typeof value !== "number") return;
      const currentSources = getSources();
      const removedSource = currentSources[value];
      const nextSources = removeSourceAt(value);
      const sourceKey = removedSource ? sourceKeyFor(removedSource.path, removedSource.pathType) : undefined;
      const currentResults = getLoadedItems();
      const hasTrackedSourceKeys = currentResults.some((item) => typeof item.sourceKey === "string");
      const nextResults = (() => {
        if (!sourceKey) return currentResults;
        if (!hasTrackedSourceKeys && currentSources.length === 1) {
          return setLoadedItems([]);
        }
        return setLoadedItems(currentResults.filter((item) => item.sourceKey !== sourceKey));
      })();
      if (sourceKey) {
        const sourcePrefix = `${COLLECTION_TOOL_ID_PREFIX}${sourceKey}|`;
        setCollectionToolSettings((current) => Object.fromEntries(Object.entries(current).filter(([toolId]) => !toolId.startsWith(sourcePrefix))));
        setCollectionSettingPopovers((current) =>
          Object.fromEntries(Object.entries(current).filter(([settingId]) => !settingId.startsWith(`setting.${sourcePrefix}`))),
        );
      }
      setPopoverValues((state) => ({
        ...state,
        "collection.sourceList": nextSources,
        "collection.results": toCollectionResultsView(nextResults, state["collection.query"], pinnedCollectionToolIds),
      }));
    },
  };

  const formTemplates: FormTemplateMap = {
    "collection.source.preview": ({ values }) => {
      const location = typeof values["collection.sourceLocation"] === "string" ? values["collection.sourceLocation"] : "";
      const sourceType = values["collection.sourceType"] === "api" ? "API" : "Local";
      return (
        <div className="world-builder-form__template-card">
          <strong>Source Preview</strong>
          <div>{location.trim().length > 0 ? `${sourceType}: ${location}` : "Enter location to preview source label"}</div>
        </div>
      );
    },
  };

  return (
    <div className={`world-builder-overlay${toolsVisible ? "" : " world-builder-overlay--tools-hidden"}`}>
      {bars.map((bar) => {
        const visibleButtons = bar.buttons.filter((button) => {
          if (!toolsVisible) return button.id === "hideShow";
          return !button.hidden;
        });
        return (
          <div key={bar.id} className={barClassName(bar)} style={barStyle(bar)}>
            {visibleButtons.map((button) => {
              const active = (() => {
                if (button.id === "hideShow") return toolsVisible;
                if (bar.id === "tools") return selectedTopButtonId === button.id;
                if (bar.id === "settings") {
                  if (button.id === "setting.__more__") return settingsOverflowOpen;
                  if (!isToggleStyle(button.button.style)) return false;
                  return selectedSettingId === button.id;
                }
                return button.button.on || Boolean(toggleState[button.id]);
              })();
              return (
                <IconButton
                  key={`${bar.id}:${button.position}:${button.id}`}
                  icon={resolveIcon(button.button.icon)}
                  label={button.button.title}
                  active={active}
                  styleVariant={button.button.style}
                  onClick={() => onButtonClick(bar.id, button)}
                />
              );
            })}
          </div>
        );
      })}

      {toolsVisible && (activePopover || activeBrushPopover) && (
        <section
          className="world-builder-layout__panel world-builder-panel"
          style={panelStyle(layoutConfig.panel, activeBrushPopover ? (layoutConfig.CustomToolSettingsPopover as ViewConfig) : activePopover)}
        >
          {activePopoverId === "brushes-components" && (
            <CollectionView values={popoverValues} onChange={onPopoverChange} callbacks={formCallbacks} templates={formTemplates} />
          )}
          {activePopoverId === "history" && (
            <HistoryView values={popoverValues} onChange={onPopoverChange} callbacks={formCallbacks} templates={formTemplates} />
          )}
          {activeBrushPopover && (
            <BrushTunablesPopover
              key={`${activePopoverId}:${editingStroke?.uid ?? "next"}`}
              title={activeBrushPopover.title}
              fields={activeBrushPopover.fields}
              values={brushPopoverValues}
              {...(layoutConfig.CustomToolSettingsPopover?.script ? { scriptModeLayout: layoutConfig.CustomToolSettingsPopover.script } : {})}
              onChange={onPopoverChange}
            />
          )}
          {activePopoverId !== "brushes-components" && activePopoverId !== "history" && activePopoverId !== "inspect" && activePopoverFormConfig && (
            <ConfigForm
              config={activePopoverFormConfig}
              values={popoverValues}
              onChange={onPopoverChange}
              callbacks={formCallbacks}
              templates={formTemplates}
            />
          )}
        </section>
      )}

      {isMorePanelActive && (
        <section className="world-builder-layout__panel world-builder-panel" style={panelStyle(layoutConfig.panel, undefined)}>
          <MoreSettingsPopover
            items={dynamicSettings.map((setting) => ({
              id: setting.id,
              title: setting.title,
              icon: setting.icon,
              isFavorite: favouriteSettings.has(setting.id),
              isActive: selectedSettingId === setting.id,
              canToggleFavorite: favouriteSettings.has(setting.id) || dynamicSettings.filter((entry) => favouriteSettings.has(entry.id)).length < MAX_FAVORITE_SETTINGS,
            }))}
            maxFavorites={MAX_FAVORITE_SETTINGS}
            favoriteCount={dynamicSettings.filter((setting) => favouriteSettings.has(setting.id)).length}
            onSelect={(settingId) => {
              const setting = dynamicSettings.find((entry) => entry.id === settingId);
              if (!setting) return;
              selectSetting(setting, { keepMoreOpenOnDirectUse: true });
            }}
            onToggleFavorite={toggleSettingFavorite}
          />
        </section>
      )}
    </div>
  );
}
