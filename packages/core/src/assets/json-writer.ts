/**
 * The project JSON writer (ported from legacy `json-writer`): laid out for people and small line diffs.
 *
 * - A small object or list of plain values goes on one line when it fits: `"position": [0, 1.5, -2]`.
 * - A long list of plain values fills lines (terrain heights, weights).
 * - Everything else is indented two spaces, keys in the order given (schema order for known fields).
 *
 * Numbers are written exactly as JSON.stringify writes them, so parsing the output gives the same data.
 */

const WIDTH = 110;

type Entry = readonly [key: string | null, value: unknown];

const isPlain = (value: unknown) =>
  value === null || (typeof value !== "object" && typeof value !== "function" && value !== undefined);
const isPlainList = (value: unknown) =>
  Array.isArray(value) && value.every((item) => isPlain(item) || item === undefined);
const isWritable = (value: unknown) =>
  value !== undefined && typeof value !== "function" && typeof value !== "symbol";

function scalar(value: unknown): string {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "bigint") throw new TypeError("can't write a BigInt as JSON");
  return JSON.stringify(value) ?? "null";
}

function entriesOf(value: object): { list: boolean; items: Entry[] } {
  if (Array.isArray(value)) {
    return { list: true, items: value.map((item): Entry => [null, isWritable(item) ? item : null]) };
  }
  return { list: false, items: Object.entries(value).filter(([, item]) => isWritable(item)) };
}

function oneLine(items: readonly Entry[], list: boolean): string {
  const parts = items.map(([key, value]) => {
    const text = isPlain(value)
      ? scalar(value)
      : `[${(value as unknown[]).map((item) => scalar(item === undefined ? null : item)).join(", ")}]`;
    return key === null ? text : `${JSON.stringify(key)}: ${text}`;
  });
  return list ? `[${parts.join(", ")}]` : `{ ${parts.join(", ")} }`;
}

function filledLines(items: readonly Entry[], inner: string, indent: string): string {
  const lines: string[] = [];
  let line = "";
  for (const [, value] of items) {
    const text = scalar(value);
    if (line && inner.length + line.length + text.length + 3 > WIDTH) {
      lines.push(line);
      line = "";
    }
    line += (line ? ", " : "") + text;
  }
  if (line) lines.push(line);
  return `[\n${lines.map((each) => inner + each).join(",\n")}\n${indent}]`;
}

function write(input: unknown, indent: string, room: number): string {
  const value =
    input !== null &&
    typeof input === "object" &&
    typeof (input as { toJSON?: unknown }).toJSON === "function"
      ? (input as { toJSON: () => unknown }).toJSON()
      : input;
  if (value === null || typeof value !== "object") return scalar(value);
  const { list, items } = entriesOf(value);
  if (items.length === 0) return list ? "[]" : "{}";
  const inner = `${indent}  `;
  // Plain values only (an object may also hold short number lists): one line when it fits. Lists of lists
  // (vertices, faces) always get one item per line.
  if (items.every(([, item]) => isPlain(item) || (!list && isPlainList(item)))) {
    const single = oneLine(items, list);
    if (single.length <= room) return single;
    if (list) return filledLines(items, inner, indent);
  }
  const body = items.map(([key, item]) => {
    const head = key === null ? "" : `${JSON.stringify(key)}: `;
    return inner + head + write(item, inner, WIDTH - inner.length - head.length - 1);
  });
  return `${list ? "[" : "{"}\n${body.join(",\n")}\n${indent}${list ? "]" : "}"}`;
}

/** Writes a value as project JSON (see above), ending with a newline. */
export function writeJson(value: unknown): string {
  return `${write(value, "", WIDTH)}\n`;
}
