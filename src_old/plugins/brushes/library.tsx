import type { BuildService } from "@sim/plugin-build";
import { AlertTriangle, Check, Lock, Paintbrush, Search, Star, Upload } from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import type { BrushesService, BrushInfo } from "./index.ts";

/** The Library's filters, picked in its top row (tools of the "library" workspace). */
export const LIBRARY_FILTERS = {
  "library.builtIn": (brush: BrushInfo) => brush.source === "built-in",
  "library.mine": (brush: BrushInfo) => brush.source === "project",
  "library.problems": (brush: BrushInfo) => brush.error !== undefined || brush.unsaved === true,
} as const;

/** Which brush the Library has selected (retained for backward compatibility). */
export function createLibrarySelection() {
  const state = { id: "" };
  const listeners = new Set<() => void>();
  return {
    get: () => state.id,
    set(id: string) {
      state.id = id;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
export type LibrarySelection = ReturnType<typeof createLibrarySelection>;

export interface Deps {
  readonly service: BrushesService;
  readonly selection: LibrarySelection;
  build(): BuildService | undefined;
  /** The picked filter tool, if any. */
  filter(): string | undefined;
  subscribeUi(listener: () => void): () => void;
  readonly tools?: readonly { readonly id: string; readonly label: string }[];
  readonly favourites?: ReadonlySet<string>;
  onToggleFavourite?(toolId: string): void;
  onPickTool?(toolId: string): void;
}

function useLive(deps: Deps): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const stops = [deps.service.subscribe(bump), deps.selection.subscribe(bump), deps.subscribeUi(bump)];
    return () => {
      for (const stop of stops) stop();
    };
  }, [deps]);
}

const CATEGORY_ORDER = ["structure", "ground", "nature", "life", "props", "filler", "zones", "brush"];
const CATEGORY_NAMES: Record<string, string> = {
  structure: "Structure",
  ground: "Ground",
  nature: "Nature",
  life: "Life",
  props: "Props",
  filler: "Filler",
  zones: "Zones",
  brush: "Other Brushes",
};

/** Clean, modern brushes list grouped by category with search, favourite star button, and import. */
export function LibraryTable(deps: Deps) {
  useLive(deps);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const filter = deps.filter();
  const keep =
    filter && filter in LIBRARY_FILTERS ? LIBRARY_FILTERS[filter as keyof typeof LIBRARY_FILTERS] : undefined;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);

  const kindOf = (id: string): string => {
    const family = deps.build()?.family(id);
    if (family?.group) return family.group.toLowerCase();
    if (id.startsWith("sculpt.") || id === "road" || id === "pond") return "ground";
    if (id === "building" || id === "wall" || id === "door" || id === "window") return "structure";
    if (id === "herd") return "life";
    if (id === "flowers") return "nature";
    if (id === "lamp" || id === "flag") return "props";
    if (id === "line") return "filler";
    return "brush";
  };

  const iconOf = (id: string) => deps.build()?.family(id)?.icon ?? Paintbrush;

  const rows = deps.service
    .list()
    .filter((brush) => !keep || keep(brush))
    .filter((brush) => {
      const text =
        `${brush.label} ${brush.id} ${kindOf(brush.id)} ${brush.source} ${brush.folder}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files;
    if (!list || list.length === 0) return;
    setStatus("Reading files...");
    const files: Record<string, string> = {};
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      if (!file) continue;
      files[file.name] = await file.text();
    }
    const res = await deps.service.importBrush(files);
    if (res.ok) {
      setStatus(`Imported "${res.value}" successfully!`);
    } else {
      setStatus(`Import error: ${res.error}`);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
    setTimeout(() => setStatus(undefined), 5000);
  };

  const resolveToolId = (brushId: string): string => {
    if (deps.tools) {
      const match = deps.tools.find(
        (t) => t.id === `build.${brushId}` || t.id.endsWith(`.${brushId}`) || t.id === brushId,
      );
      if (match) return match.id;
    }
    return `build.${brushId}`;
  };

  // Group filtered brushes by category
  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const k = kindOf(row.id);
    const list = grouped.get(k) ?? [];
    list.push(row);
    grouped.set(k, list);
  }

  const sortedCategories = [...grouped.keys()].sort((a, b) => {
    const indexA = CATEGORY_ORDER.indexOf(a);
    const indexB = CATEGORY_ORDER.indexOf(b);
    if (indexA !== -1 && indexB !== -1) return indexA - indexB;
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    return a.localeCompare(b);
  });

  return (
    <div className="library" style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, overflow: "hidden" }}>
      {/* Pinned Header: Search + Import + Status + Count (NEVER SCROLLS) */}
      <div className="library__header" style={{ flexShrink: 0, display: "flex", flexDirection: "column", gap: "10px", paddingBottom: "10px" }}>
        {/* Top search and import bar */}
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <div style={{ position: "relative", flex: 1, display: "flex", alignItems: "center" }}>
            <Search
              size={14}
              style={{
                position: "absolute",
                left: "10px",
                color: "var(--sim-text-muted, rgba(0, 0, 0, 0.45))",
                pointerEvents: "none",
              }}
            />
            <input
              type="search"
              aria-label="Search brushes"
              placeholder="Search brushes..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: "100%",
                padding: "7px 10px 7px 30px",
                fontSize: "12px",
                fontFamily: "inherit",
                background: "rgba(255, 255, 255, 0.75)",
                border: "1px solid var(--sim-border, rgba(0, 0, 0, 0.18))",
                borderRadius: "8px",
                color: "var(--sim-text, #2c2c2a)",
                outline: "none",
                boxSizing: "border-box",
              }}
            />
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".ts,.jsonc,.json"
            style={{ display: "none" }}
            onChange={handleImport}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              padding: "6px 12px",
              fontSize: "12px",
              fontWeight: 500,
              cursor: "pointer",
              whiteSpace: "nowrap",
              borderRadius: "8px",
              border: "1px solid var(--sim-accent-border, #85b7eb)",
              background: "var(--sim-accent-bg, #e6f1fb)",
              color: "var(--sim-accent, #185fa5)",
              transition: "opacity 0.15s, background 0.15s",
            }}
          >
            <Upload size={13} strokeWidth={2} />
            <span>Import</span>
          </button>
        </div>

        {status && (
          <div
            style={{
              padding: "6px 10px",
              fontSize: "11px",
              borderRadius: "6px",
              background: status.includes("error") ? "#fef2f2" : "#f0fdf4",
              color: status.includes("error") ? "#b91c1c" : "#15803d",
              border: `1px solid ${status.includes("error") ? "#fecaca" : "#bbf7d0"}`,
            }}
          >
            {status}
          </div>
        )}

        {/* Item count header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: "11px",
            color: "var(--sim-text-muted, rgba(0, 0, 0, 0.45))",
            padding: "0 2px",
          }}
        >
          <span>{rows.length} {rows.length === 1 ? "brush" : "brushes"}</span>
          <span>Grouped by category</span>
        </div>
      </div>

      {/* ONLY the brushes list scrolls */}
      <div
        className="library__list"
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          paddingRight: "4px",
        }}
      >
        {sortedCategories.map((category) => {
          const items = grouped.get(category) ?? [];
          const categoryTitle =
            CATEGORY_NAMES[category] ??
            (category.length > 0 ? category.charAt(0).toUpperCase() + category.slice(1) : "Other");

          return (
            <div key={category} style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              {/* Category Header */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "4px 8px",
                  fontSize: "11px",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  color: "var(--sim-text-muted, rgba(0, 0, 0, 0.5))",
                  borderBottom: "1px solid rgba(0, 0, 0, 0.08)",
                }}
              >
                <span>{categoryTitle}</span>
                <span style={{ fontSize: "10px", fontWeight: 500, opacity: 0.6 }}>{items.length}</span>
              </div>

              {/* Items in this category */}
              {items.map((brush) => {
                const Icon = iconOf(brush.id);
                const isCatalog = brush.source === "built-in";
                const hasError = Boolean(brush.error);
                const toolId = resolveToolId(brush.id);
                const isActive = deps.filter() === toolId;
                const isClickable = Boolean(deps.onPickTool);
                const isFav = deps.favourites ? deps.favourites.has(toolId) : false;

                return (
                  <div
                    key={brush.id}
                    className={`library__row${isClickable ? " library__row--clickable" : ""}${
                      isActive ? " library__row--active" : ""
                    }`}
                    onClick={() => {
                      if (deps.onPickTool) {
                        deps.onPickTool(toolId);
                      }
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      background: isActive ? "rgba(230, 241, 251, 0.85)" : "rgba(255, 255, 255, 0.6)",
                      border: isActive ? "1px solid var(--sim-accent-border, #85b7eb)" : "0.5px solid rgba(0, 0, 0, 0.08)",
                      boxShadow: "0 1px 2px rgba(0, 0, 0, 0.02)",
                      userSelect: "none",
                      cursor: isClickable ? "pointer" : "default",
                      transition: "background 0.15s, border-color 0.15s",
                    }}
                  >
                    {/* Left side: Icon + Label + Path */}
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <div
                        style={{
                          width: "28px",
                          height: "28px",
                          borderRadius: "6px",
                          background: "rgba(0, 0, 0, 0.04)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          color: "var(--sim-text, #2c2c2a)",
                          flexShrink: 0,
                        }}
                      >
                        <Icon size={16} strokeWidth={1.8} />
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                        <span
                          style={{
                            fontSize: "13px",
                            fontWeight: 600,
                            color: "var(--sim-text, #2c2c2a)",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {brush.label}
                        </span>
                        <span
                          style={{
                            fontSize: "10px",
                            color: "var(--sim-text-muted, rgba(0, 0, 0, 0.45))",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {brush.folder}
                        </span>
                      </div>
                    </div>

                    {/* Right side: Source + Status + Star Favourite */}
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                      {/* Source badge */}
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "3px",
                          fontSize: "10px",
                          padding: "2px 6px",
                          borderRadius: "999px",
                          background: isCatalog ? "rgba(71, 85, 105, 0.08)" : "rgba(16, 185, 129, 0.1)",
                          color: isCatalog ? "#475569" : "#059669",
                          fontWeight: 500,
                        }}
                      >
                        {isCatalog && <Lock size={9} />}
                        <span>{isCatalog ? "catalog" : "project"}</span>
                      </span>

                      {/* Status indicator */}
                      {hasError ? (
                        <span
                          title={brush.error}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "2px",
                            fontSize: "10px",
                            padding: "2px 6px",
                            borderRadius: "999px",
                            background: "#fef2f2",
                            color: "#dc2626",
                            fontWeight: 500,
                          }}
                        >
                          <AlertTriangle size={9} />
                          <span>error</span>
                        </span>
                      ) : brush.unsaved ? (
                        <span
                          style={{
                            fontSize: "10px",
                            padding: "2px 6px",
                            borderRadius: "999px",
                            background: "#fffbeb",
                            color: "#b45309",
                            fontWeight: 500,
                          }}
                        >
                          unsaved
                        </span>
                      ) : (
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "2px",
                            fontSize: "10px",
                            padding: "2px 5px",
                            borderRadius: "999px",
                            background: "rgba(16, 185, 129, 0.08)",
                            color: "#10b981",
                            fontWeight: 500,
                          }}
                        >
                          <Check size={9} strokeWidth={2.5} />
                          <span>ok</span>
                        </span>
                      )}

                      {/* Favourite Star Button */}
                      {deps.onToggleFavourite && (
                        <button
                          type="button"
                          aria-label={isFav ? `Remove ${brush.label} from favourites` : `Add ${brush.label} to favourites`}
                          onClick={(e) => {
                            e.stopPropagation();
                            deps.onToggleFavourite?.(toolId);
                          }}
                          style={{
                            background: "none",
                            border: "none",
                            padding: "4px",
                            borderRadius: "6px",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: isFav ? "#eab308" : "rgba(0, 0, 0, 0.22)",
                            transition: "all 0.15s ease",
                          }}
                          onMouseEnter={(e) => {
                            if (!isFav) e.currentTarget.style.color = "#ca8a04";
                          }}
                          onMouseLeave={(e) => {
                            if (!isFav) e.currentTarget.style.color = isFav ? "#eab308" : "rgba(0, 0, 0, 0.22)";
                          }}
                        >
                          <Star size={15} fill={isFav ? "#eab308" : "none"} strokeWidth={isFav ? 0 : 1.8} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {rows.length === 0 && (
        <div
          style={{
            padding: "24px 12px",
            textAlign: "center",
            fontSize: "12px",
            color: "var(--sim-text-muted, rgba(0, 0, 0, 0.45))",
          }}
        >
          No brushes match "{search}"
        </div>
      )}
    </div>
  );
}

/** Details view (preserved for the Library workspace). */
export function LibraryDetails({
  deps,
  open,
  tryIt,
}: {
  readonly deps: Deps;
  open(path: string): void;
  tryIt(id: string): void;
}) {
  useLive(deps);
  const [note, setNote] = useState("");
  const brush = deps.service.list().find((b) => b.id === deps.selection.get());

  if (!brush) {
    return <div className="files__note">Select a brush from the library to view details.</div>;
  }

  return (
    <>
      <div className="sim-panel__sub">{brush.label}</div>
      <div className="files__note">
        {brush.source === "built-in"
          ? "Catalog: an external reference. Copy it to customize."
          : "This project's brush: edit its files, the app reloads it when they're saved."}
      </div>
      <div className="files__note">{brush.folder}</div>
      <div className="sim-history__actions">
        <button type="button" onClick={() => open(`${brush.folder}/brush.ts`)}>
          open brush.ts
        </button>
        <button type="button" onClick={() => open(`${brush.folder}/brush.jsonc`)}>
          open brush.jsonc
        </button>
        <button
          type="button"
          onClick={async () => {
            const copied = await deps.service.copy(brush.id);
            setNote(copied.ok ? `Copied to brushes/${copied.value}.` : copied.error);
            if (copied.ok) deps.selection.set(copied.value);
          }}
        >
          make a copy
        </button>
        {deps.build()?.family(brush.id)?.tunables && (
          <button type="button" onClick={() => tryIt(brush.id)}>
            try in Work Bench
          </button>
        )}
      </div>
      {note && <div className="files__note">{note}</div>}
    </>
  );
}
