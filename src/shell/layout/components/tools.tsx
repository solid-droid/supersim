import { FloatButton, type ToolDef } from "@sim/ui";
import { Ellipsis, Star } from "lucide-react";
import toolsConfig from "./tools.json";

export const MAX_FAVOURITE_TOOLS = 4;

/** Returns true if tool is Inspect */
export const isInspectTool = (tool: ToolDef): boolean =>
  tool.id === "gm.inspect" ||
  tool.id.toLowerCase().includes("inspect") ||
  tool.label.toLowerCase() === "inspect";

/** Returns true if tool is Erase */
export const isEraseTool = (tool: ToolDef): boolean =>
  tool.id === "gm.erase" ||
  tool.id.toLowerCase().includes("erase") ||
  tool.label.toLowerCase() === "erase";

export interface ToolsProps {
  readonly tools: readonly ToolDef[];
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  readonly isToolsOpen: boolean;
  readonly swappedToolId?: string | undefined;
  onPickTool(id: string): void;
  onToggleMoreTools(): void;
}

/**
 * Calculates visible tools with stable positions:
 * - Slot 0: The swappable tool icon (retained when picking other UI tools; replaced when picked from more options).
 * - Slots 1–4: Exactly 4 favourite tools.
 * - Right end: Fixed Inspect and Erase tools.
 */
export function getVisibleTools(
  tools: readonly ToolDef[],
  favourites: ReadonlySet<string>,
  swappedToolId?: string | undefined,
): { displayTools: ToolDef[]; hasMore: boolean } {
  if (tools.length === 0) return { displayTools: [], hasMore: false };

  // 1. Identify fixed tools (Inspect and Erase) for the right end
  const inspectTool = tools.find(isInspectTool);
  const eraseTool = tools.find(isEraseTool);
  const fixedIds = new Set<string>();
  if (inspectTool) fixedIds.add(inspectTool.id);
  if (eraseTool) fixedIds.add(eraseTool.id);

  // 2. Filter non-fixed tools
  const nonFixedTools = tools.filter((t) => !fixedIds.has(t.id));

  // 3. Exactly 4 favourite tools (from user favourites or config/tool defaults)
  const isFav = (t: ToolDef) =>
    favourites.has(t.id) ||
    (favourites.size === 0 && (toolsConfig.defaultFavourites.includes(t.id) || Boolean(t.favourite)));

  const explicitFavs = nonFixedTools.filter(isFav);
  const nonFavs = nonFixedTools.filter((t) => !isFav(t));

  const candidateFavs: ToolDef[] = [...explicitFavs.slice(0, MAX_FAVOURITE_TOOLS)];
  const remainingForFavs = nonFavs.filter((t) => !candidateFavs.some((f) => f.id === t.id));

  while (candidateFavs.length < MAX_FAVOURITE_TOOLS && remainingForFavs.length > 0) {
    const next = remainingForFavs.shift();
    if (next) candidateFavs.push(next);
  }

  // 4. Slot 0 is the swappable tool from more tools:
  // Starts with default from config or first available non-favourite, and gets replaced when a tool is picked from more tools
  let swappableTool: ToolDef | undefined;
  if (swappedToolId) {
    swappableTool = tools.find((t) => t.id === swappedToolId);
  }
  if (!swappableTool && toolsConfig.defaultSwappableTool) {
    swappableTool = tools.find((t) => t.id === toolsConfig.defaultSwappableTool);
  }
  if (!swappableTool) {
    const available = nonFixedTools.filter((t) => !candidateFavs.some((f) => f.id === t.id));
    swappableTool = available[0] ?? nonFixedTools[0];
  }

  // 5. Deduplicate favourite slots if swappableTool happens to be one of them
  const displayedFavs = candidateFavs.filter((t) => t.id !== swappableTool?.id);
  while (displayedFavs.length < MAX_FAVOURITE_TOOLS && remainingForFavs.length > 0) {
    const next = remainingForFavs.shift();
    if (next && next.id !== swappableTool?.id) {
      displayedFavs.push(next);
    }
  }

  // 6. Construct stable display order:
  // [Slot 0 (swappable), Slot 1–4 (4 favourites), Inspect, Erase]
  const displayTools: ToolDef[] = [];
  if (swappableTool) {
    displayTools.push(swappableTool);
  }
  displayTools.push(...displayedFavs);
  if (inspectTool) {
    displayTools.push(inspectTool);
  }
  if (eraseTool) {
    displayTools.push(eraseTool);
  }

  const hasMore = tools.length > displayTools.length;
  return { displayTools, hasMore };
}

/**
 * Tools row added into the header (right side buttons in header in desktop resolutions).
 * - Slot 0: Swappable tool icon from more tools (retains previously selected tool icon, no swapping back).
 * - Slots 1–4: 4 fixed favourite tools.
 * - Right end: Inspect and Erase fixed tools.
 */
export function Tools({
  tools,
  activeTool,
  favourites,
  isToolsOpen,
  swappedToolId,
  onPickTool,
  onToggleMoreTools,
}: ToolsProps) {
  if (tools.length === 0) return null;

  const { displayTools, hasMore } = getVisibleTools(tools, favourites, swappedToolId);

  return (
    <div className="sim-row shell__tools">
      {hasMore && (
        <FloatButton
          icon={Ellipsis}
          label="All tools"
          dashed
          active={isToolsOpen}
          onClick={onToggleMoreTools}
        />
      )}
      {displayTools.map((tool) => (
        <FloatButton
          key={tool.id}
          icon={tool.icon}
          label={tool.label}
          active={tool.id === activeTool}
          dashed={!favourites.has(tool.id) && !isInspectTool(tool) && !isEraseTool(tool)}
          onClick={() => onPickTool(tool.id)}
        />
      ))}
    </div>
  );
}

export interface AllToolsGridProps {
  readonly tools: readonly ToolDef[];
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  onPickTool(id: string): void;
  onToggleStar(id: string): void;
}

/**
 * All tools grouped by category with star pin/unpin toggles.
 * Inspect and Erase are fixed tools, so they don't have togglable star pins.
 */
export function AllToolsGrid({
  tools,
  activeTool,
  favourites,
  onPickTool,
  onToggleStar,
}: AllToolsGridProps) {
  if (tools.length === 0) return <div className="sim-panel__sub">No tools installed yet.</div>;
  const groups = [...new Set(tools.map((tool) => tool.group))];

  return (
    <>
      {groups.map((group) => (
        <div key={group}>
          <div className="sim-panel__sub">{group}</div>
          <div className="shell__more">
            {tools
              .filter((tool) => tool.group === group)
              .map((tool) => {
                const isFixed = isInspectTool(tool) || isEraseTool(tool);
                return (
                  <span key={tool.id} className="shell__more-item">
                    <FloatButton
                      icon={tool.icon}
                      label={tool.label}
                      active={tool.id === activeTool}
                      onClick={() => onPickTool(tool.id)}
                    />
                    {tool.label.toLowerCase()}
                    {!isFixed && (
                      <button
                        type="button"
                        className={`shell__star${favourites.has(tool.id) ? " shell__star--on" : ""}`}
                        aria-label={`${favourites.has(tool.id) ? "Unpin" : "Pin"} ${tool.label}`}
                        onClick={() => onToggleStar(tool.id)}
                      >
                        <Star size={12} aria-hidden />
                      </button>
                    )}
                  </span>
                );
              })}
          </div>
        </div>
      ))}
    </>
  );
}
