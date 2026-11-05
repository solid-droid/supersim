import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { IconButton, type BaseButtonConfig } from "../../../shared/DesignSystem/Button";
import {
  collectFormDefaults,
  createFormConfigFromSettings,
  type FormCallbackMap,
  type FormTemplateMap,
  type FormValue,
} from "../../../shared/form/form";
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
}

interface DynamicContext {
  readonly selectedTopButtonId?: string | undefined;
  readonly selectedToolId?: string | undefined;
  readonly favouriteSettings: ReadonlySet<string>;
}

type DynamicSettingsLoader = (context: DynamicContext) => readonly ViewSetting[];
type CatalogBrushEntry = Readonly<Record<string, unknown>>;
interface CatalogLoadResult {
  readonly items: readonly LoadedItem[];
  readonly catalogVersion?: string;
  readonly catalogName?: string;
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

function loadDynamicSettings(context: DynamicContext): readonly ViewSettingButton[] {
  const selectedTopButton = context.selectedTopButtonId ? viewRegistry[context.selectedTopButtonId] : undefined;
  return selectedTopButton?.settingsButtons ?? (context.selectedToolId ? settingsCatalog[context.selectedToolId] : []) ?? [];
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

function mapCatalogToLoadedItems(catalog: unknown): CatalogLoadResult {
  const brushes = (catalog as { brushes?: readonly CatalogBrushEntry[] }).brushes;
  const catalogNameRaw = (catalog as { name?: unknown }).name;
  const catalogName = typeof catalogNameRaw === "string" ? catalogNameRaw.trim() : undefined;
  const catalogVersionRaw = (catalog as { version?: unknown }).version;
  const catalogVersion =
    typeof catalogVersionRaw === "string" || typeof catalogVersionRaw === "number" ? String(catalogVersionRaw) : undefined;
  if (!Array.isArray(brushes)) return { items: [], ...(catalogVersion ? { catalogVersion } : {}), ...(catalogName ? { catalogName } : {}) };
  const items = brushes.map((entry, index) => {
    const label = typeof entry.label === "string" ? entry.label : undefined;
    const path = typeof entry.path === "string" ? entry.path : undefined;
    const group = typeof entry.group === "string" ? entry.group : undefined;
    const versionRaw = entry.version;
    const version = typeof versionRaw === "string" || typeof versionRaw === "number" ? String(versionRaw) : undefined;
    const pathTypeRaw = entry.pathType;
    const pathType = pathTypeRaw === "relative" || pathTypeRaw === "full" || pathTypeRaw === "remote" ? pathTypeRaw : "relative";
    return {
      name: label ?? path ?? `Tool ${index + 1}`,
      kind: group ?? "Brush",
      ...(path ? { path } : {}),
      ...(version ? { version } : {}),
      pathType,
    };
  });
  return { items, ...(catalogVersion ? { catalogVersion } : {}), ...(catalogName ? { catalogName } : {}) };
}

async function loadCatalogFromSource(sourcePath: string, pathType: SourcePathType): Promise<CatalogLoadResult> {
  const resolvedUrl = resolveSourceUrl(sourcePath, pathType);
  const response = await fetch(resolvedUrl, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Failed to load catalog from ${resolvedUrl} (${response.status})`);
  }
  const catalog = await response.json();
  const loaded = mapCatalogToLoadedItems(catalog);
  if (loaded.items.length === 0) {
    throw new Error(`Catalog at ${resolvedUrl} has no brushes array entries`);
  }
  return loaded;
}

function upsertSourceItems(current: readonly LoadedItem[], sourceKey: string, incoming: readonly LoadedItem[]): readonly LoadedItem[] {
  const withoutSource = current.filter((entry) => entry.sourceKey !== sourceKey);
  return [...withoutSource, ...incoming];
}

function hasCatalogVersionChanged(previousVersion: string | undefined, nextVersion: string | undefined): boolean {
  if (typeof previousVersion === "string" && typeof nextVersion === "string") {
    return previousVersion !== nextVersion;
  }
  return true;
}

async function loadAllSources(
  sources: readonly SourceEntry[],
  currentItems: readonly LoadedItem[],
): Promise<{ readonly loaded: readonly LoadedItem[]; readonly updatedSources: readonly SourceEntry[] }> {
  const updatedSources: SourceEntry[] = [...sources];
  const loadedBySource: LoadedItem[][] = sources.map(() => []);
  const results = await Promise.allSettled(
    sources.map(async (source, index) => {
      const sourceKey = sourceKeyFor(source.path, source.pathType);
      const loadedSource = await loadCatalogFromSource(source.path, source.pathType);
      const updatedSource: SourceEntry = {
        ...source,
        ...(loadedSource.catalogName ? { name: loadedSource.catalogName } : {}),
        ...(loadedSource.catalogVersion ? { catalogVersion: loadedSource.catalogVersion } : {}),
      };
      const existingSourceItems = currentItems.filter((item) => item.sourceKey === sourceKey);
      const changed = hasCatalogVersionChanged(source.catalogVersion, loadedSource.catalogVersion);
      const nextItems = changed ? loadedSource.items.map((item) => ({ ...item, sourceKey })) : [...existingSourceItems];
      return { index, updatedSource, nextItems };
    }),
  );
  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      updatedSources[result.value.index] = result.value.updatedSource;
      loadedBySource[result.value.index] = result.value.nextItems;
      return;
    }
    console.error(`Failed to refresh source ${sources[index]?.path ?? index}`, result.reason);
    const source = sources[index];
    if (!source) return;
    const sourceKey = sourceKeyFor(source.path, source.pathType);
    loadedBySource[index] = currentItems.filter((item) => item.sourceKey === sourceKey);
  });
  const loaded = loadedBySource.flat();
  return { loaded, updatedSources };
}

function collectionQueryValue(value: FormValue | undefined): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function filterCollectionResults(items: readonly LoadedItem[], queryValue: FormValue | undefined): readonly LoadedItem[] {
  const query = collectionQueryValue(queryValue);
  if (query.length === 0) return items;
  return items.filter((item) =>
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

export function WorldBuilderLayout() {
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
  const [toggleState, setToggleState] = useState<Record<string, boolean>>({});
  const [settingsOverflowOpen, setSettingsOverflowOpen] = useState(false);
  const [popoverValues, setPopoverValues] = useState<ViewValues>(() => ({
    ...initialPopoverValues(viewRegistry),
    "collection.sourceList": sources,
    "collection.results": loadedItems,
    "collection.sourcePathType": "local",
  }));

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

  const context: DynamicContext = useMemo(() => ({ selectedTopButtonId, selectedToolId, favouriteSettings }), [selectedTopButtonId, selectedToolId, favouriteSettings]);

  const immutableWorkspaceTools = useMemo(
    () => toolCatalog.slice(0, Math.max(0, workspaceToolConfig.immutableCount)),
    [],
  );
  const collectionToolButtons = useMemo(
    () => loadedItems.map(mapLoadedItemToToolButton),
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
  const dynamicSettings = useMemo(() => loadDynamicSettings(context), [context]);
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
    () => (selectedTopButtonId && !isToolButtonId(selectedTopButtonId) ? `top:${selectedTopButtonId}` : `tool:${selectedToolId ?? "none"}`),
    [selectedTopButtonId, selectedToolId],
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
    if (activeSettingPopoverId && hasPopoverFor(activeSettingPopoverId)) return activeSettingPopoverId;
    if (selectedTopButtonId && !isToolButtonId(selectedTopButtonId) && hasPopoverFor(selectedTopButtonId)) return selectedTopButtonId;
    if (selectedToolId && hasPopoverFor(selectedToolId)) return selectedToolId;
    return undefined;
  }, [activeSettingPopoverId, selectedTopButtonId, selectedToolId, settingsOverflowOpen]);

  const activePopover = useMemo(() => {
    if (!activePopoverId) return undefined;
    const base = viewRegistry[activePopoverId]?.popover;
    if (!base) return undefined;
    const callbackSettings = base.callbackId ? popoverCallbackRegistry[base.callbackId]?.(context) ?? [] : [];
    const baseSettings = base.settings ?? [];
    return {
      ...base,
      settings: [...baseSettings, ...callbackSettings],
    } as ViewConfig;
  }, [activePopoverId, context]);
  const isMorePanelActive = toolsVisible && settingsOverflowOpen;

  const selectSetting = (setting: ViewSettingButton, options?: { readonly keepMoreOpenOnDirectUse?: boolean }) => {
    const opensPopover = hasPopoverFor(setting.id);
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
      const nextTopSelection = selectedTopButtonId === button.id ? undefined : button.id;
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
        selectSetting(matchedSetting);
      } else {
        setActiveSettingPopoverId(hasPopoverFor(button.id) ? button.id : undefined);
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
        .then(({ loaded, updatedSources }) => {
          setSources(updatedSources);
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
            const loadedWithSource = loaded.items.map((item) => ({ ...item, sourceKey: newSourceKey }));
            const merged = upsertSourceItems(getLoadedItems(), newSourceKey, loadedWithSource);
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
          const loadedWithSource = loaded.items.map((item) => ({ ...item, sourceKey }));
          const merged = upsertSourceItems(getLoadedItems(), sourceKey, loadedWithSource);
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

      {toolsVisible && activePopover && (
        <section className="world-builder-layout__panel world-builder-panel" style={panelStyle(layoutConfig.panel, activePopover)}>
          {activePopoverId === "brushes-components" && (
            <CollectionView values={popoverValues} onChange={onPopoverChange} callbacks={formCallbacks} templates={formTemplates} />
          )}
          {activePopoverId === "history" && (
            <HistoryView values={popoverValues} onChange={onPopoverChange} callbacks={formCallbacks} templates={formTemplates} />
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
