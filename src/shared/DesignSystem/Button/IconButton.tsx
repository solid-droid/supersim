import type { IconButtonProps } from "./types";

export function IconButton({
  icon: Icon,
  label,
  active,
  dashed,
  small,
  disabled,
  styleVariant,
  onClick,
}: IconButtonProps) {
  const classes = ["sim-fb"];
  if (active) classes.push("sim-fb--active");
  if (dashed) classes.push("sim-fb--dashed");
  if (small) classes.push("sim-fb--small");
  if (styleVariant === "ghost") classes.push("sim-fb--ghost");
  return (
    <button
      type="button"
      className={classes.join(" ")}
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={small ? 16 : 18} strokeWidth={1.75} aria-hidden />
    </button>
  );
}
