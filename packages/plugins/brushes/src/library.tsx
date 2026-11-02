import type { BuildService } from "@sq/sim-plugin-build";
import { useEffect, useReducer, useState } from "react";
import type { BrushesService, BrushInfo } from "./index.ts";

/** The Library's filters, picked in its top row (tools of the "library" workspace). */
export const LIBRARY_FILTERS = {
  "library.builtIn": (brush: BrushInfo) => brush.source === "built-in",
  "library.mine": (brush: BrushInfo) => brush.source === "project",
  "library.problems": (brush: BrushInfo) => brush.error !== undefined || brush.unsaved === true,
} as const;

/** Which brush the Library has selected: its Details option shows it. */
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

interface Deps {
  readonly service: BrushesService;
  readonly selection: LibrarySelection;
  build(): BuildService | undefined;
  /** The picked filter tool, if any. */
  filter(): string | undefined;
  subscribeUi(listener: () => void): () => void;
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

/** Every brush as a table (plan §3.5, Library): search, filter from the top row, tap a row for its details. */
export function LibraryTable(deps: Deps) {
  useLive(deps);
  const [search, setSearch] = useState("");
  const filter = deps.filter();
  const keep =
    filter && filter in LIBRARY_FILTERS ? LIBRARY_FILTERS[filter as keyof typeof LIBRARY_FILTERS] : undefined;
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const kindOf = (id: string) => deps.build()?.family(id)?.group ?? "filler";
  const rows = deps.service
    .list()
    .filter((brush) => !keep || keep(brush))
    .filter((brush) => {
      const text =
        `${brush.label} ${brush.id} ${kindOf(brush.id)} ${brush.source} ${brush.folder}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => a.label.localeCompare(b.label));
  const selected = deps.selection.get();
  return (
    <div className="library">
      <input
        type="search"
        className="library__search"
        aria-label="Search the library"
        placeholder="search brushes, kinds, files"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <table className="library__table">
        <thead>
          <tr>
            <th>name</th>
            <th>kind</th>
            <th>source</th>
            <th>status</th>
            <th>folder</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((brush) => (
            <tr
              key={brush.id}
              aria-selected={brush.id === selected}
              onClick={() => deps.selection.set(brush.id === selected ? "" : brush.id)}
            >
              <td>{brush.label}</td>
              <td>{kindOf(brush.id)}</td>
              <td>{brush.source === "built-in" ? "built in 🔒" : "this project"}</td>
              <td>{brush.error ? `⚠ ${brush.error}` : brush.unsaved ? "unsaved edits" : "ok"}</td>
              <td className="library__folder">{brush.folder}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <div className="files__note">Nothing matches.</div>}
    </div>
  );
}

/** The selected brush: where its files are, open them, copy it, or try it in the Work Bench. */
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
  if (!brush) return <div className="files__note">Tap a row in the table to see a brush here.</div>;
  return (
    <>
      <div className="sim-panel__sub">{brush.label}</div>
      <div className="files__note">
        {brush.source === "built-in"
          ? "Built in: a read-only reference. Copy it to make your own."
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
