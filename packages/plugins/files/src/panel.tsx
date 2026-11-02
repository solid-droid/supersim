import type { ProjectService } from "@sq/sim-core";
import { useEffect, useReducer, useState } from "react";
import { type FileProblem, type ProjectFiles, WORLD_FILE } from "./project-files.ts";

/** What the panel shows besides the files themselves: problems, a conflict, the last message. */
export interface PanelState {
  problems: readonly FileProblem[];
  conflict: string | undefined;
  message: string | undefined;
}

export function createPanelState() {
  const listeners = new Set<() => void>();
  const state: PanelState = { problems: [], conflict: undefined, message: undefined };
  return {
    state,
    update(patch: Partial<PanelState>) {
      Object.assign(state, patch);
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type PanelStore = ReturnType<typeof createPanelState>;

function useRefresh(store: PanelStore): void {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => store.subscribe(bump), [store]);
  useEffect(() => {
    const timer = setInterval(bump, 500); // the unsaved count follows the command journal
    return () => clearInterval(timer);
  }, []);
}

function download(file: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = file.split("/").at(-1) ?? file;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** The Project panel (plan §3.5, no autosave): save with a confirm step, save a copy, open, reveal, problems. */
export function ProjectPanel({
  project,
  files,
  store,
}: {
  readonly project: ProjectService;
  readonly files: ProjectFiles;
  readonly store: PanelStore;
}) {
  useRefresh(store);
  const [confirming, setConfirming] = useState(false);
  const [copyName, setCopyName] = useState("");
  const [projects, setProjects] = useState<readonly string[]>();
  const { state } = store;
  const unsaved = files.unsavedChanges();
  const changed = files.changedFiles();

  const save = async () => {
    const result = await files.save();
    setConfirming(false);
    store.update({
      problems: result.problems,
      message: result.problems.length
        ? undefined
        : `Saved ${result.written.join(", ") || "nothing (no changes)"}.`,
    });
  };
  const saveCopy = async () => {
    const target = project.fsFor(copyName);
    if (!copyName.trim() || !target) return;
    const result = await files.save(target);
    store.update({
      problems: result.problems,
      message: result.problems.length
        ? undefined
        : `Saved a copy as "${copyName}". Open it from the list below.`,
    });
  };

  return (
    <>
      <div className="sim-panel__sub">
        {project.name} · {project.location}
      </div>
      <div className="sim-panel__sub">
        {unsaved > 0 ? `${unsaved} unsaved change${unsaved > 1 ? "s" : ""}` : "everything saved"}
      </div>

      {state.problems.map((problem) => (
        <div key={problem.file} className="files__card files__card--problem">
          {problem.message}
          <div className="files__note">The last good version stays loaded.</div>
        </div>
      ))}
      {state.conflict && (
        <div className="files__card">
          {state.conflict} changed on disk while you have unsaved changes here.
          <div className="sim-history__actions">
            <button
              type="button"
              onClick={async () => {
                await files.reloadWorld();
                store.update({ conflict: undefined, message: "Loaded the version from disk." });
              }}
            >
              use the file
            </button>
            <button type="button" onClick={() => store.update({ conflict: undefined })}>
              keep mine
            </button>
          </div>
        </div>
      )}
      {state.message && <div className="files__note">{state.message}</div>}

      {confirming ? (
        <div className="files__card">
          Save {changed.length ? changed.map((file) => file.file).join(", ") : "(nothing changed)"} to{" "}
          {project.location}?
          <div className="sim-history__actions">
            <button type="button" onClick={save}>
              save
            </button>
            <button type="button" onClick={() => setConfirming(false)}>
              cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="sim-history__actions">
          <button type="button" disabled={!project.onHub} onClick={() => setConfirming(true)}>
            save…
          </button>
          <button
            type="button"
            onClick={() => navigator.clipboard?.writeText(`${project.location}/${WORLD_FILE}`)}
          >
            copy path
          </button>
          <button
            type="button"
            onClick={() => {
              const world = files.changedFiles().find((file) => file.file === WORLD_FILE);
              download(WORLD_FILE, world?.text ?? "");
            }}
          >
            download world
          </button>
        </div>
      )}
      {!project.onHub && (
        <div className="files__note">
          No hub running: changes live in this tab only. Start the hub to save to data/sim.
        </div>
      )}

      <div className="sim-panel__sub">save a copy</div>
      <div className="files__row">
        <input
          type="text"
          aria-label="copy name"
          placeholder="new-glade"
          value={copyName}
          onChange={(e) => setCopyName(e.target.value)}
        />
        <button type="button" disabled={!project.onHub || !copyName.trim()} onClick={saveCopy}>
          save copy
        </button>
      </div>

      <div className="sim-panel__sub">projects</div>
      {projects === undefined ? (
        <button
          type="button"
          className="files__link"
          onClick={async () => setProjects(await project.listProjects())}
        >
          show projects
        </button>
      ) : (
        <div className="sim-history__actions">
          {projects.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === project.name}
              onClick={() => project.open(name)}
            >
              {name}
            </button>
          ))}
          {projects.length === 0 && <span className="files__note">none yet</span>}
        </div>
      )}
    </>
  );
}
