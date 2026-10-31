import {
  type ComponentRegistry,
  type ConfigLayer,
  loadWorld,
  type ProjectFs,
  parseJsonc,
  saveWorld,
  type World,
  writeJson,
} from "@sq/sim-core";
import {
  childPath,
  type Fields,
  FORMAT_KEY,
  type Issue,
  type JsonSchema,
  type StructSchema,
} from "@sq/sim-schema";

export const WORLD_FILE = "world.jsonc";
export const SETTINGS_FILE = "settings.jsonc";
/** JSON Schema for settings.jsonc, so VS Code autocompletes and checks every plugin's settings. */
export const SETTINGS_SCHEMA_FILE = ".schemas/settings.json";

export interface ProjectFilesOptions {
  readonly fs: ProjectFs;
  readonly world: World;
  readonly components: ComponentRegistry;
  /** The project settings layer (what settings.jsonc holds). */
  readonly settings: ConfigLayer;
  /** Settings schemas of running plugins, for the generated JSON Schema. */
  readonly settingsSchemas: () => readonly { readonly id: string; readonly schema: StructSchema<Fields> }[];
  /** How many changes the command journal holds: unsaved = it grew since the last load or save. */
  readonly journalLength: () => number;
}

export interface FileProblem {
  readonly file: string;
  readonly message: string;
}

/** What happened when a file changed outside the app (e.g. saved in VS Code). */
export type ExternalChange =
  | { readonly kind: "ignored" }
  | { readonly kind: "applied"; readonly file: string; readonly issues: readonly Issue[] }
  | { readonly kind: "broken"; readonly problem: FileProblem }
  | { readonly kind: "conflict"; readonly file: string };

/** One JSON Schema for settings.jsonc built from every running plugin's settings schema (keys `plugin.field`). */
export function settingsJsonSchema(
  schemas: readonly { readonly id: string; readonly schema: StructSchema<Fields> }[],
): JsonSchema {
  const properties: Record<string, unknown> = { $schema: { type: "string" } };
  for (const { id, schema } of schemas) {
    for (const [key, field] of Object.entries(schema.fields)) properties[childPath(id, key)] = field.json();
  }
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "SuperSim project settings",
    type: "object",
    properties,
  };
}

/**
 * The project's files: world.jsonc (entities), settings.jsonc (project settings) and the generated JSON Schema.
 * Saving is always explicit (no autosave) and writes only files whose text changed.
 */
export function createProjectFiles(options: ProjectFilesOptions) {
  const { fs, world, components, settings } = options;
  /** Text of each file as last loaded or written: unchanged files aren't rewritten; our own writes aren't reloaded. */
  const known = new Map<string, string>();
  const state = { savedAt: options.journalLength() };

  const settingsText = () => {
    const values = settings.ownValues();
    const sorted = Object.fromEntries(
      Object.keys(values)
        .sort()
        .map((key) => [key, values[key]]),
    );
    return writeJson({ $schema: SETTINGS_SCHEMA_FILE, ...sorted });
  };
  const worldText = () => writeJson({ [FORMAT_KEY]: 1, ...saveWorld(world, components) });
  const schemaText = () => writeJson(settingsJsonSchema(options.settingsSchemas()));
  /** Every project file and the text it would have now. */
  const allFiles = () => [
    { file: WORLD_FILE, text: worldText() },
    { file: SETTINGS_FILE, text: settingsText() },
    { file: SETTINGS_SCHEMA_FILE, text: schemaText() },
  ];

  const parseFile = async (
    file: string,
  ): Promise<{ text: string; doc: unknown } | FileProblem | undefined> => {
    const read = await fs.read(file);
    if (!read.ok) return undefined; // missing: a new project
    const parsed = parseJsonc(read.value);
    if (!parsed.ok)
      return { file, message: `${file}:${parsed.error.line}:${parsed.error.column} ${parsed.error.message}` };
    return { text: read.value, doc: parsed.value };
  };

  const applySettings = (doc: unknown) => {
    const values = { ...(doc as Record<string, unknown>) };
    delete values.$schema;
    settings.replace(values);
  };

  return {
    /** Reads the project into the world and settings. Missing files mean a new, empty project. */
    async load(): Promise<{ issues: readonly Issue[]; problems: readonly FileProblem[] }> {
      const problems: FileProblem[] = [];
      const issues: Issue[] = [];
      const settingsFile = await parseFile(SETTINGS_FILE);
      if (settingsFile && "message" in settingsFile) problems.push(settingsFile);
      else if (settingsFile) {
        applySettings(settingsFile.doc);
        known.set(SETTINGS_FILE, settingsFile.text);
      }
      const worldFile = await parseFile(WORLD_FILE);
      if (worldFile && "message" in worldFile) problems.push(worldFile);
      else if (worldFile) {
        issues.push(...loadWorld(world, worldFile.doc, components));
        known.set(WORLD_FILE, worldFile.text);
      }
      const schemaFile = await fs.read(SETTINGS_SCHEMA_FILE);
      if (schemaFile.ok) known.set(SETTINGS_SCHEMA_FILE, schemaFile.value);
      state.savedAt = options.journalLength();
      return { issues, problems };
    },

    /** Changes made since the last load or save. */
    unsavedChanges: () => Math.max(0, options.journalLength() - state.savedAt),

    /** The files a save would write now (only those whose text differs from what's on disk). */
    changedFiles(): readonly { readonly file: string; readonly text: string }[] {
      return allFiles().filter(({ file, text }) => known.get(file) !== text);
    },

    /** Writes the changed files (or every file into `target`, for "save as copy"). */
    async save(
      target?: ProjectFs,
    ): Promise<{ written: readonly string[]; problems: readonly FileProblem[] }> {
      const copying = target !== undefined;
      const files = copying ? allFiles() : this.changedFiles();
      const written: string[] = [];
      const problems: FileProblem[] = [];
      for (const { file, text } of files) {
        const result = await (target ?? fs).write(file, text);
        if (!result.ok) problems.push({ file, message: result.error });
        else {
          written.push(file);
          if (!copying) known.set(file, text);
        }
      }
      if (!copying && problems.length === 0) state.savedAt = options.journalLength();
      return { written, problems };
    },

    /**
     * A file changed on disk. Our own writes are ignored; a broken file keeps the last good version; settings apply
     * at once; the world reloads only when there are no unsaved changes here (otherwise it's a conflict to resolve).
     */
    async externalChange(file: string): Promise<ExternalChange> {
      if (file !== SETTINGS_FILE && file !== WORLD_FILE) return { kind: "ignored" };
      const parsed = await parseFile(file);
      if (!parsed) return { kind: "ignored" };
      if ("message" in parsed) return { kind: "broken", problem: parsed };
      if (known.get(file) === parsed.text) return { kind: "ignored" };
      if (file === SETTINGS_FILE) {
        applySettings(parsed.doc);
        known.set(file, parsed.text);
        return { kind: "applied", file, issues: [] };
      }
      if (this.unsavedChanges() > 0) return { kind: "conflict", file };
      return this.reloadWorld(parsed);
    },

    /** Takes the world from disk, dropping unsaved changes here (the "use theirs" answer to a conflict). */
    async reloadWorld(already?: { text: string; doc: unknown }): Promise<ExternalChange> {
      const parsed = already ?? (await parseFile(WORLD_FILE));
      if (!parsed) return { kind: "ignored" };
      if ("message" in parsed) return { kind: "broken", problem: parsed };
      const issues = loadWorld(world, parsed.doc, components);
      known.set(WORLD_FILE, parsed.text);
      state.savedAt = options.journalLength();
      return { kind: "applied", file: WORLD_FILE, issues };
    },
  };
}

export type ProjectFiles = ReturnType<typeof createProjectFiles>;
