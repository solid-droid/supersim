import type { PlayerService } from "@sq/sim-plugin-player";
import {
  EVERY_WORKSPACE,
  FloatButton,
  GlassGrid,
  inWorkspace,
  type OptionDef,
  Panel,
  type ToolDef,
  WORLD,
} from "@sq/sim-ui";
import {
  CircleDot,
  Ellipsis,
  EllipsisVertical,
  Eye,
  EyeOff,
  Folders,
  Gauge,
  Hammer,
  Pause,
  Play,
  Settings,
  Sparkles,
  Star,
} from "lucide-react";
import { type MouseEvent, useEffect, useReducer, useState } from "react";
import type { Running } from "../boot.ts";
import { registerAppOptions } from "./app-options.tsx";
import { SettingsForms } from "./panels.tsx";
import { PerfOverlay } from "./perf-overlay.tsx";
import { SoundControl } from "./sound-control.tsx";
import { WORKSPACES } from "./workspaces.ts";

type Open =
  | { readonly kind: "option"; readonly id: string }
  | { readonly kind: "more" | "tools" }
  | undefined;

/** Re-renders whenever plugins add or remove tools and options, or the workspace or active tool changes. */
function useRegistry(running: Running): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => running.ui.subscribe(bump), [running]);
  useEffect(() => registerAppOptions(running), [running]);
}

/** Ctrl+Z / Ctrl+Shift+Z undo and redo on desktop (plan §3.5, History). */
function useUndoKeys(running: Running): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      if (event.shiftKey) running.kernel.commands.redo();
      else running.kernel.commands.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running]);
}

/** Tiles of every tool in the panel; tap to use (closes), star to pin to the top row (plan §3.5). */
function AllTools({
  tools,
  active,
  favourites,
  onUse,
  onStar,
}: {
  readonly tools: readonly ToolDef[];
  readonly active: string | undefined;
  readonly favourites: ReadonlySet<string>;
  onUse(id: string): void;
  onStar(id: string): void;
}) {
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
                    active={tool.id === active}
                    onClick={() => onUse(tool.id)}
                  />
                  {tool.label.toLowerCase()}
                  <button
                    type="button"
                    className={`shell__star${favourites.has(tool.id) ? " shell__star--on" : ""}`}
                    aria-label={`${favourites.has(tool.id) ? "Unpin" : "Pin"} ${tool.label}`}
                    onClick={() => onStar(tool.id)}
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

/**
 * The floating chrome (plan §3.5): corner buttons, tool row, settings column, one panel. Each workspace brings its
 * own canvas: the world (World Builder), a plugin's canvas (the Work Bench stage), its main panel on a plain page,
 * or frosted glass over the world (Settings).
 */
export function Shell({ running }: { readonly running: Running }) {
  const { ui } = running;
  const [hidden, setHidden] = useState(false);
  const [glass, setGlass] = useState(false);
  const player = running.use<PlayerService>("player");
  const [playing, setPlaying] = useState(player?.playing ?? false);
  // Player mode lives in the player plugin; the button reflects it (a tap on Play, Escape, a plugin stopping it).
  useEffect(() => player?.subscribe(() => setPlaying(player.playing)), [player]);
  const [building, setBuilding] = useState(false);
  const [open, setOpen] = useState<Open>();
  const [assistant, setAssistant] = useState(false);
  const [perf, setPerf] = useState(() => new URLSearchParams(window.location.search).has("perf"));
  const [unpinned, setUnpinned] = useState<ReadonlySet<string>>(new Set());
  const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set());
  /** Where closing Settings goes back to. */
  const [back, setBack] = useState(WORLD);
  useRegistry(running);
  useUndoKeys(running);

  const workspace = ui.workspace;
  const space = WORKSPACES.find((tile) => tile.id === workspace);
  const options = ui.options();
  const main = space?.main ? options.find((option) => option.id === space.main) : undefined;
  const tools = ui.tools().filter((tool) => inWorkspace(tool, workspace));
  const here = options.filter((option) => inWorkspace(option, workspace) && option.id !== space?.main);
  const custom = ui.canvas(workspace);
  const canvas: "world" | "glass" | "own" | "page" =
    workspace === WORLD ? "world" : workspace === "settings" ? "glass" : custom ? "own" : "page";

  // The world isn't drawn while another canvas covers it (it keeps running).
  useEffect(() => {
    running
      .use<{ setPaused(paused: boolean): void }>("render")
      ?.setPaused(canvas === "own" || canvas === "page");
  }, [running, canvas]);

  const switchTo = (id: string) => {
    if (id === ui.workspace) return;
    if (id === "settings") setBack(ui.workspace);
    ui.setWorkspace(id);
    setOpen(undefined);
    // Other workspaces are for editing: their tools and settings show straight away.
    setBuilding(id !== WORLD);
  };

  // A plugin asked to open one of its options (e.g. tool settings after selecting something). Read in a
  // subscription, not during render: render may run twice and must not consume the request.
  useEffect(
    () =>
      ui.subscribe(() => {
        const id = ui.takeRequestedOption();
        if (!id) return;
        const target = ui.options().find((option) => option.id === id)?.workspace ?? WORLD;
        if (target !== EVERY_WORKSPACE && target !== ui.workspace) ui.setWorkspace(target);
        setBuilding(true);
        setOpen({ kind: "option", id });
      }),
    [ui],
  );

  const favourites = new Set(
    tools
      .filter((tool) => (tool.favourite || pinned.has(tool.id)) && !unpinned.has(tool.id))
      .map((tool) => tool.id),
  );
  const activeTool = tools.find((tool) => tool.id === ui.activeTool);
  const rowTools = [
    ...tools.filter((tool) => favourites.has(tool.id)),
    ...(activeTool && !favourites.has(activeTool.id) ? [activeTool] : []),
  ];
  const pinnedOptions = here.filter((option) => option.pinned);
  const moreOptions = here.filter((option) => !option.pinned);
  const openOption = open?.kind === "option" ? options.find((option) => option.id === open.id) : undefined;
  // The corner button opens the assistant's own panel (the game master build has it; player builds don't).
  const assistantOption = options.find((option) => option.id === "assistant.chat");

  const toggle = (next: NonNullable<Open>) =>
    setOpen((current) =>
      current?.kind === next.kind &&
      (next.kind !== "option" || (current.kind === "option" && current.id === next.id))
        ? undefined
        : next,
    );
  const pickTool = (id: string) => ui.setActiveTool(ui.activeTool === id ? undefined : id);
  const star = (id: string) => {
    const on = favourites.has(id);
    setPinned((set) => new Set([...set].filter((x) => x !== id).concat(on ? [] : [id])));
    setUnpinned((set) => new Set([...set].filter((x) => x !== id).concat(on ? [id] : [])));
  };
  const setBuild = (on: boolean) => {
    setBuilding(on);
    if (!on) {
      ui.setActiveTool(undefined);
      setOpen(undefined);
    }
  };
  const close = () => setOpen(undefined);
  const leaveSettings = () => switchTo(back === "settings" ? WORLD : back);
  // Settings is look-and-go: a button outside it and its own column closes it (before that button acts).
  const closeSettingsOnOtherButton = (event: MouseEvent) => {
    const target = event.target as Element;
    if (
      ui.workspace === "settings" &&
      target.closest("button") &&
      !target.closest(".shell__page, .shell__panel, .shell__options, .shell__glass")
    )
      leaveSettings();
  };
  const tiles = WORKSPACES.map(({ main: mainId, ...tile }) => ({
    ...tile,
    active: tile.id === workspace,
    disabled:
      tile.disabled === true ||
      !(
        tile.id === WORLD ||
        tile.id === "settings" ||
        ui.canvas(tile.id) !== undefined ||
        (mainId !== undefined && options.some((option) => option.id === mainId))
      ),
  }));
  const libraryOn = tiles.some((tile) => tile.id === "library" && !tile.disabled);

  return (
    <div className={`shell${hidden ? " shell--hidden" : ""}`} onClickCapture={closeSettingsOnOtherButton}>
      {canvas !== "world" && (
        <div className={`shell__canvas shell__canvas--${canvas}`}>
          {canvas === "own" && custom?.render()}
          {canvas === "glass" && (
            <div className="shell__page">
              <Panel icon={Settings} title="Settings" onClose={leaveSettings}>
                <SettingsForms running={running} />
              </Panel>
            </div>
          )}
          {canvas === "page" && main && (
            <div className="shell__page">
              <Panel icon={main.icon} title={space?.name ?? main.label}>
                {main.body()}
              </Panel>
            </div>
          )}
        </div>
      )}

      <div className="sim-row shell__top-left">
        <FloatButton
          icon={hidden ? EyeOff : Eye}
          label={hidden ? "Show buttons" : "Hide buttons"}
          small
          onClick={() => setHidden(!hidden)}
        />
        <span className="shell__fade shell__inline">
          <FloatButton icon={CircleDot} label="Workspaces" active={glass} onClick={() => setGlass(!glass)} />
          <FloatButton
            icon={Folders}
            label={libraryOn ? "Library" : "Library (coming)"}
            disabled={!libraryOn}
            active={workspace === "library"}
            onClick={() => switchTo(workspace === "library" ? WORLD : "library")}
          />
          <FloatButton
            icon={playing ? Pause : Play}
            label={playing ? "Leave player mode" : "Player mode"}
            active={playing}
            onClick={() => {
              if (playing) player?.stop();
              else {
                switchTo(WORLD);
                player?.start();
              }
              if (!player) setPlaying(!playing);
              if (!playing) setBuild(false);
            }}
          />
          <SoundControl running={running} />
        </span>
      </div>

      <div className="shell__fade shell__top-right">
        {workspace === WORLD || !space ? (
          <FloatButton
            icon={Hammer}
            label={building ? "Leave build mode" : "Build"}
            active={building}
            onClick={() => setBuild(!building)}
          />
        ) : (
          <FloatButton
            icon={space.icon}
            label={building ? `Hide ${space.name} tools` : `${space.name} tools`}
            active={building}
            onClick={() => setBuild(!building)}
          />
        )}
      </div>

      {building && (
        <div className="shell__fade">
          {tools.length > 0 && (
            <div className="sim-row shell__tools">
              <FloatButton
                icon={Ellipsis}
                label="All tools"
                dashed
                active={open?.kind === "tools"}
                onClick={() => toggle({ kind: "tools" })}
              />
              {rowTools.map((tool) => (
                <FloatButton
                  key={tool.id}
                  icon={tool.icon}
                  label={tool.label}
                  active={tool.id === ui.activeTool}
                  dashed={!favourites.has(tool.id)}
                  onClick={() => pickTool(tool.id)}
                />
              ))}
            </div>
          )}
          <div className="sim-col shell__options">
            {pinnedOptions.map((option) => (
              <FloatButton
                key={option.id}
                icon={option.icon}
                label={option.label}
                active={open?.kind === "option" && open.id === option.id}
                onClick={() => toggle({ kind: "option", id: option.id })}
              />
            ))}
            {(moreOptions.length > 0 || workspace === WORLD) && (
              <FloatButton
                icon={EllipsisVertical}
                label="More options"
                dashed
                active={open?.kind === "more"}
                onClick={() => toggle({ kind: "more" })}
              />
            )}
          </div>
        </div>
      )}

      {open && (
        <div className="shell__fade shell__panel">
          {openOption && (
            <Panel icon={openOption.icon} title={openOption.label} onClose={close}>
              {openOption.body()}
            </Panel>
          )}
          {open.kind === "more" && (
            <Panel icon={EllipsisVertical} title="More options" onClose={close}>
              <div className="shell__more">
                {workspace === WORLD && (
                  <span className="shell__more-item">
                    <FloatButton
                      icon={Gauge}
                      label="Performance"
                      active={perf}
                      onClick={() => setPerf(!perf)}
                    />
                    performance
                  </span>
                )}
                {moreOptions.map((option: OptionDef) => (
                  <span key={option.id} className="shell__more-item">
                    <FloatButton
                      icon={option.icon}
                      label={option.label}
                      onClick={() => setOpen({ kind: "option", id: option.id })}
                    />
                    {option.label.toLowerCase()}
                  </span>
                ))}
              </div>
            </Panel>
          )}
          {open.kind === "tools" && (
            <Panel icon={Ellipsis} title="All tools" onClose={close}>
              <AllTools
                tools={tools}
                active={ui.activeTool}
                favourites={favourites}
                onUse={(id) => {
                  pickTool(id);
                  setOpen(undefined);
                }}
                onStar={star}
              />
            </Panel>
          )}
        </div>
      )}

      {perf && workspace === WORLD && (
        <div className="shell__fade">
          <PerfOverlay running={running} />
        </div>
      )}

      {glass && (
        <div className="shell__glass">
          <GlassGrid
            tiles={tiles}
            onPick={(id) => {
              setGlass(false);
              switchTo(id);
            }}
          />
        </div>
      )}

      {assistantOption && workspace !== "assistant" && (
        <div className="shell__fade shell__assistant">
          {assistant && (
            <Panel icon={Sparkles} title="Assistant" onClose={() => setAssistant(false)}>
              {assistantOption.body()}
            </Panel>
          )}
          <FloatButton
            icon={Sparkles}
            label="Assistant"
            active={assistant}
            onClick={() => setAssistant(!assistant)}
          />
        </div>
      )}
    </div>
  );
}
