/** The colour dots every colour choice offers first (Tiny Glade-like soft tones); "any colour" opens a picker. */
export const PALETTE = [
  "#d9c7b0",
  "#c0705a",
  "#8f9a86",
  "#e8d9c2",
  "#9fb8c8",
  "#c9b79c",
  "#b4a7d6",
  "#6f5a46",
  "#f2efe8",
  "#e0b85a",
] as const;

/** Colour dots plus an "any colour" dot: the one way to pick a colour, in forms and the colour panel alike. */
export function Swatches({
  name,
  value,
  onChange,
}: {
  readonly name: string;
  readonly value: string;
  onChange(colour: string): void;
}) {
  const current = /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : "#d9c7b0";
  const own = !PALETTE.some((swatch) => swatch === current);
  return (
    <fieldset className="sim-swatches" aria-label={name}>
      {PALETTE.map((swatch) => (
        <button
          key={swatch}
          type="button"
          aria-label={`${name} ${swatch}`}
          aria-pressed={current === swatch}
          style={{ background: swatch }}
          onClick={() => onChange(swatch)}
        />
      ))}
      <input
        type="color"
        aria-label={`${name}: any colour`}
        title="Any colour"
        className={own ? "sim-swatches__own sim-swatches__own--on" : "sim-swatches__own"}
        style={own ? { background: current } : undefined}
        value={current}
        onChange={(event) => onChange(event.target.value)}
      />
    </fieldset>
  );
}
