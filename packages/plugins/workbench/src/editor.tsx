import type { BrushesService } from "@sq/sim-plugin-brushes";
import { movedBrushData } from "@sq/sim-plugin-brushes";
import { useEffect, useReducer, useRef, useState } from "react";

/** An edit is previewed this long after typing stops. */
const PREVIEW_AFTER_MS = 600;

/** Code families from before brushes were files: their sources sat in the world settings. */
export interface OldCodeFamilies {
  ids(): readonly string[];
  source(id: string): string;
  /** Takes one out of the settings (an undoable command), once it's moved to brush files. */
  remove(id: string): void;
}

/**
 * The project's brushes as code in the Work Bench: pick one and a file, edit it (CodeMirror, loaded on first use)
 * and see it rebuild live. Edits stay in memory until "save brush" writes the files (no autosave); VS Code edits
 * to the same files reload here too.
 */
export function BrushCode({
  brushes,
  old,
  open,
}: {
  readonly brushes: BrushesService;
  readonly old: OldCodeFamilies;
  open(path: string): void;
}) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => brushes.subscribe(bump), [brushes]);
  const mine = brushes.list().filter((brush) => brush.source === "project");
  const [selected, setSelected] = useState<string>(mine[0]?.id ?? "");
  const [file, setFile] = useState("brush.ts");
  const [files, setFiles] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    void brushes.files(selected).then((loaded) => {
      if (live) setFiles(loaded);
    });
    return () => {
      live = false;
    };
  }, [brushes, selected]);

  // The editor starts from the file's text and is made once per brush and file (typing doesn't remake it).
  const start = useRef<string | undefined>(undefined);
  start.current = files[file];
  const loaded = files[file] !== undefined;
  useEffect(() => {
    const parent = host.current;
    const text = start.current;
    if (!parent || !selected || !loaded || text === undefined) return;
    let disposed = false;
    const view: { destroy?: () => void } = {};
    const timer: { id: ReturnType<typeof setTimeout> | undefined } = { id: undefined };
    void (async () => {
      const [{ EditorView, basicSetup }, { javascript }] = await Promise.all([
        import("codemirror"),
        import("@codemirror/lang-javascript"),
      ]);
      if (disposed) return;
      const editor = new EditorView({
        doc: text,
        parent,
        extensions: [
          basicSetup,
          javascript({ typescript: file.endsWith(".ts") }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            clearTimeout(timer.id);
            const next = update.state.doc.toString();
            timer.id = setTimeout(() => void brushes.edit(selected, file, next), PREVIEW_AFTER_MS);
          }),
        ],
      });
      view.destroy = () => editor.destroy();
    })();
    return () => {
      disposed = true;
      clearTimeout(timer.id);
      view.destroy?.();
    };
  }, [brushes, selected, file, loaded]);

  const current = brushes.list().find((brush) => brush.id === selected);
  const unsaved = selected ? brushes.unsaved(selected) : false;
  return (
    <>
      <div className="files__note">
        Your project's brushes, as code. Edits show at once and are saved to the brush's files only when you
        press save. To start from a built-in brush, copy it in the Brushes panel.
      </div>
      <div className="sim-history__actions">
        {mine.map((brush) => (
          <button
            key={brush.id}
            type="button"
            aria-pressed={brush.id === selected}
            onClick={() => {
              setSelected(brush.id);
              setFile("brush.ts");
            }}
          >
            {brush.label}
            {brushes.unsaved(brush.id) ? " •" : ""}
          </button>
        ))}
      </div>
      <div className="files__row">
        <input
          type="text"
          aria-label="new brush"
          placeholder="new brush name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          type="button"
          onClick={async () => {
            setSelected(await brushes.create(name || "My brush"));
            setFile("brush.ts");
            setName("");
          }}
        >
          new
        </button>
      </div>
      {old.ids().length > 0 && (
        <div className="files__card">
          Code families from before brushes were files:
          <div className="sim-history__actions">
            {old.ids().map((id) => (
              <button
                key={id}
                type="button"
                onClick={async () => {
                  const source = old.source(id);
                  const label = /export const label = "([^"]*)"/.exec(source)?.[1] ?? id;
                  const moved = await brushes.create(`code.${id}`, {
                    "brush.jsonc": movedBrushData(label),
                    "brush.ts": source,
                  });
                  old.remove(id);
                  setSelected(moved);
                  setNote(`Moved ${label}: press save to write its files.`);
                }}
              >
                move {id} to brush files
              </button>
            ))}
          </div>
        </div>
      )}
      {note && <div className="files__note">{note}</div>}
      {selected && current && (
        <>
          <div className="sim-history__actions">
            {Object.keys(files)
              .sort()
              .map((name) => (
                <button key={name} type="button" aria-pressed={name === file} onClick={() => setFile(name)}>
                  {name}
                </button>
              ))}
          </div>
          <div ref={host} key={`${selected}/${file}`} className="workbench__code" />
          {current.error ? (
            <div className="files__card files__card--problem">{current.error}</div>
          ) : (
            <div className="files__note">Works. Pick its tool ({current.label}) and draw.</div>
          )}
          <div className="sim-history__actions">
            <button
              type="button"
              disabled={!unsaved}
              onClick={async () => {
                const saved = await brushes.save(selected);
                setNote(saved.ok ? `Saved to ${current.folder}.` : saved.error);
              }}
            >
              save brush
            </button>
            <button type="button" disabled={!unsaved} onClick={() => void brushes.discard(selected)}>
              discard edits
            </button>
            <button type="button" onClick={() => open(`${current.folder}/${file}`)}>
              open in VS Code
            </button>
          </div>
        </>
      )}
    </>
  );
}
