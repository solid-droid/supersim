import { err, ok, type Result } from "../result.ts";

export interface JsoncError {
  readonly message: string;
  readonly line: number;
  readonly column: number;
}

/**
 * Blanks out comments and trailing commas with spaces, keeping every other character in place so that
 * positions in JSON.parse errors still match the original text.
 */
function blankJsoncExtras(text: string): string {
  const out = text.split("");
  let i = 0;
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " ";
  };
  while (i < text.length) {
    const char = text[i];
    if (char === '"') {
      i++;
      while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
      i++;
    } else if (char === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? text.length : end;
      blank(i, stop);
      i = stop;
    } else if (char === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      blank(i, stop);
      i = stop;
    } else if (char === ",") {
      let next = i + 1;
      while (next < text.length && /\s/.test(out[next] ?? "")) next++;
      if (out[next] === "}" || out[next] === "]") out[i] = " ";
      i++;
    } else {
      i++;
    }
  }
  return out.join("");
}

function position(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, offset);
  const line = before.split("\n").length;
  return { line, column: offset - before.lastIndexOf("\n") };
}

/** Reads JSON with comments and trailing commas (`.jsonc`), the format of every SuperSim file. */
export function parseJsonc(text: string): Result<unknown, JsoncError> {
  const cleaned = blankJsoncExtras(text);
  try {
    return ok(JSON.parse(cleaned));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const offset = Number(/position (\d+)/.exec(message)?.[1] ?? Number.NaN);
    const where = Number.isNaN(offset) ? { line: 1, column: 1 } : position(text, offset);
    return err({ message, ...where });
  }
}
