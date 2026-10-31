import type { WorkerLike } from "./jobs.ts";
import type { Result } from "./result.ts";

export interface FileChange {
  readonly path: string;
  readonly type: "created" | "changed" | "deleted";
}

/**
 * Project files, relative to the project root. Implemented by each platform adapter (Tauri file system, browser
 * storage, memory in tests).
 */
export interface ProjectFs {
  read(path: string): Promise<Result<string, string>>;
  write(path: string, text: string): Promise<Result<void, string>>;
  /** Paths of files under a folder (recursively), relative to the project root. */
  list(folder: string): Promise<Result<readonly string[], string>>;
  /** Reports changes made outside the app (e.g. edits in VS Code) for live reload. */
  watch?(listener: (changes: readonly FileChange[]) => void): () => void;
}

/** Small device preferences (not authored content): last workspace, window size, favourites cache. */
export interface KeyValue {
  get(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface GpuInfo {
  readonly webgpu: boolean;
  readonly renderer?: string;
}

/** What the kernel and plugins need from the device they run on (architecture §4.11). */
export interface Platform {
  readonly kind: "tauri" | "browser" | "headless";
  readonly fs: ProjectFs;
  readonly storage: KeyValue;
  /** Hardware threads available; sizes the job pool. */
  readonly threads: number;
  /** Starts a job worker; absent where workers aren't available (headless runs jobs inline). */
  spawnWorker?(): WorkerLike;
  readonly gpu?: GpuInfo;
}

/** The "project" service the app provides: which project is open and where its files live (data/sim/<name>). */
export interface ProjectService {
  readonly name: string;
  /** Shown to people: `data/sim/<name>` on the hub machine, or "this tab only" without a hub. */
  readonly location: string;
  readonly onHub: boolean;
  /** Other projects (empty without a hub). */
  listProjects(): Promise<readonly string[]>;
  /** Files of any project, e.g. to save a copy under a new name (undefined without a hub). */
  fsFor(name: string): ProjectFs | undefined;
  /** Opens another project (reloads the app with it). */
  open(name: string): void;
}
