import { useMemo, useState, type CSSProperties } from "react";
import { IconButton, type BaseButtonConfig } from "../../../shared/DesignSystem/Button";
import { resolveIcon } from "../../../shared/components/overlay-kit/icon-registry";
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

interface LayoutConfig {
  readonly bars: readonly LayoutBarConfig[];
}

interface DynamicButton {
  readonly id: string;
  readonly icon: string;
  readonly title: string;
  readonly active?: boolean;
}

interface DynamicContext {
  readonly selectedToolId?: string | undefined;
  readonly favouriteTools: ReadonlySet<string>;
  readonly favouriteSettings: ReadonlySet<string>;
}

const layoutConfig = configJson as LayoutConfig;

const toolCatalog = [
  { id: "tool.terrain", icon: "mountain", title: "Terrain" },
  { id: "tool.sculpt", icon: "brush", title: "Sculpt" },
  { id: "tool.paint", icon: "paintbrush", title: "Paint" },
  { id: "tool.paths", icon: "shapes", title: "Paths" },
] as const;

const toolSettingsCatalog: Readonly<Record<string, readonly DynamicButton[]>> = {
  "tool.terrain": [
    { id: "setting.radius", icon: "slidersHorizontal", title: "Radius" },
    { id: "setting.noise", icon: "wrench", title: "Noise" },
    { id: "setting.height", icon: "mountain", title: "Height" },
    { id: "setting.more", icon: "ellipsis", title: "More Settings" },
  ],
  "tool.sculpt": [
    { id: "setting.strength", icon: "slidersHorizontal", title: "Strength" },
    { id: "setting.smooth", icon: "brush", title: "Smooth" },
    { id: "setting.falloff", icon: "wrench", title: "Falloff" },
    { id: "setting.more", icon: "ellipsis", title: "More Settings" },
  ],
  "tool.paint": [
    { id: "setting.material", icon: "paintbrush", title: "Material" },
    { id: "setting.opacity", icon: "slidersHorizontal", title: "Opacity" },
    { id: "setting.blend", icon: "wrench", title: "Blend" },
    { id: "setting.more", icon: "ellipsis", title: "More Settings" },
  ],
};

function loadExternalTools(): readonly DynamicButton[] {
  return [];
}

function loadDynamicTools(context: DynamicContext): readonly DynamicButton[] {
  const favFirst = [
    ...toolCatalog.filter((tool) => context.favouriteTools.has(tool.id)),
    ...toolCatalog.filter((tool) => !context.favouriteTools.has(tool.id)),
  ];
  const external = loadExternalTools();
  return [...favFirst, ...external];
}

function loadDynamicSettings(context: DynamicContext): readonly DynamicButton[] {
  if (!context.selectedToolId) return [];
  const source = toolSettingsCatalog[context.selectedToolId] ?? [];
  return [
    ...source.filter((setting) => context.favouriteSettings.has(setting.id)),
    ...source.filter((setting) => !context.favouriteSettings.has(setting.id)),
  ];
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

function sortByPosition(buttons: readonly LayoutButtonConfig[]): LayoutButtonConfig[] {
  return [...buttons].sort((a, b) => a.position - b.position);
}

function isToolButtonId(id: string): boolean {
  return id.startsWith("tool.");
}

export function WorldBuilderLayout() {
  const [toolsVisible, setToolsVisible] = useState(true);
  const [selectedTopButtonId, setSelectedTopButtonId] = useState<string | undefined>();
  const [selectedToolId, setSelectedToolId] = useState<string | undefined>("tool.terrain");
  const [selectedSettingId, setSelectedSettingId] = useState<string | undefined>();
  const [favouriteTools, setFavouriteTools] = useState<ReadonlySet<string>>(new Set());
  const [favouriteSettings, setFavouriteSettings] = useState<ReadonlySet<string>>(new Set());
  const [toggleState, setToggleState] = useState<Record<string, boolean>>({});

  const context: DynamicContext = useMemo(
    () => ({ selectedToolId, favouriteTools, favouriteSettings }),
    [selectedToolId, favouriteTools, favouriteSettings],
  );

  const dynamicTools = useMemo(() => loadDynamicTools(context), [context]);
  const dynamicSettings = useMemo(() => loadDynamicSettings(context), [context]);

  const bars = useMemo(() => {
    return layoutConfig.bars.map((bar) => {
      const sorted = sortByPosition(bar.buttons);
      const dynamicSlots = sorted.filter((button) => button.dynamic);
      const staticButtons = sorted.filter((button) => !button.dynamic);
      const source = bar.id === "tools" ? dynamicTools : dynamicSettings;
      const mappedDynamic = dynamicSlots.map((slot, index) => {
        const item = source[index];
        if (!item) return slot;
        return {
          ...slot,
          id: item.id,
          button: {
            ...slot.button,
            icon: item.icon,
            title: item.title,
            on: bar.id === "tools" ? selectedToolId === item.id : selectedSettingId === item.id,
          },
        } satisfies LayoutButtonConfig;
      });
      return {
        ...bar,
        buttons: sortByPosition([...staticButtons, ...mappedDynamic]),
      };
    });
  }, [dynamicSettings, dynamicTools, selectedSettingId, selectedToolId]);

  const handleToggleToolsVisibility = () => {
    setToolsVisible((current) => !current);
  };

  const handleToggleFavourite = (type: "tool" | "setting", id: string) => {
    if (type === "tool") {
      setFavouriteTools((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      return;
    }
    setFavouriteSettings((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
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
      if (!nextTopSelection) {
        setSelectedToolId(undefined);
        return;
      }
      if (isToolButtonId(nextTopSelection)) {
        setSelectedToolId(nextTopSelection);
      } else {
        setSelectedToolId(undefined);
      }
      return;
    }
    if (barId === "settings" && button.id.startsWith("setting.")) {
      if (selectedSettingId === button.id) handleToggleFavourite("setting", button.id);
      setSelectedSettingId(button.id);
      return;
    }
    setToggleState((current) => ({
      ...current,
      [button.id]: !current[button.id],
    }));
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
    </div>
  );
}