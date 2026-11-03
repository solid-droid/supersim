/**
 * Outcome of an operation that can fail in an expected way (bad file, missing asset, offline).
 * Bugs throw instead; see engineering.md §3.3.
 */
export type Result<T, E = string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}
