import { FloatButton, type ToolDef } from "@sim/ui";
import { Ellipsis, Star } from "lucide-react";

export const MAX_VISIBLE_TOOLS = 7;

export interface ToolsProps {
  readonly tools: readonly ToolDef[];
  readonly activeTool?: string | undefined;
  readonly favourites: ReadonlySet<string>;
  readonly isToolsOpen: boolean;
  onPickTool(id: string): void;
  onToggleMoreTools(): void;
}

/**
 * Tools row added into the header (right side buttons in header in desktop resolutions).
 * Limits max visible tools to 7, hiding remaining tools inside the more button.
 */
export function Tools({
  tools,
  activeTool,
  favourites,
  isToolsOpen,
  onPickTool,
  onToggleMoreTools,
}: ToolsProps) {
  if (tools.length === 0) return null;

  // Starred / favourite tools come first
  const favList = tools.filter((t) => favourites.has(t.id));
  const activeObj = activeTool ? tools.find((t) => t.id === activeTool) : undefined;
  
  // Build visible list: prioritize favourites, ensure active tool is visible, cap at MAX_VISIBLE_TOOLS (7)
  const visible: ToolDef[] = [...favList];
  if (activeObj && !visible.some((t) => t.id === activeObj.id)) {
    visible.push(activeObj);
  }

  // Fill up to 7 with remaining tools if space permits
  for (const tool of tools) {
    if (visible.length >= MAX_VISIBLE_TOOLS) break;
    if (!visible.some((t) => t.id === tool.id)) {
      visible.push(tool);
    }
  }

  // Trim to max 7
  const displayTools = visible.slice(0, MAX_VISIBLE_TOOLS);
  const hasMore = tools.length > displayTools.length || tools.length > MAX_VISIBLE_TOOLS;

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
          dashed={!favourites.has(tool.id)}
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
              .map((tool) => (
                <span key={tool.id} className="shell__more-item">
                  <FloatButton
                    icon={tool.icon}
                    label={tool.label}
                    active={tool.id === activeTool}
                    onClick={() => onPickTool(tool.id)}
                  />
                  {tool.label.toLowerCase()}
                  <button
                    type="button"
                    className={`shell__star${favourites.has(tool.id) ? " shell__star--on" : ""}`}
                    aria-label={`${favourites.has(tool.id) ? "Unpin" : "Pin"} ${tool.label}`}
                    onClick={() => onToggleStar(tool.id)}
                  >
                    <Star size={12} aria-hidden />
                  </button>
                </span>
              ))}
          </div>
        </div>
      ))}
    </>
  );
}
