import type { LucideIcon } from "lucide-react";

export interface FloatButtonProps {
  readonly icon: LucideIcon;
  /** Spoken by screen readers and shown on hover / long-press. */
  readonly label: string;
  /** Highlighted: the picked tool, the open option, a mode that's on. */
  readonly active?: boolean;
  /** Dashed ring: "more" buttons, or a picked tool that isn't a favourite. */
  readonly dashed?: boolean;
  /** Smaller and quieter (the eye). */
  readonly small?: boolean;
  /** Fainter and not clickable (a workspace that isn't built yet). */
  readonly disabled?: boolean;
  readonly onClick?: () => void;
}

/** The one round button every part of the floating UI is made of (plan §3.5). */
export function FloatButton({
  icon: Icon,
  label,
  active,
  dashed,
  small,
  disabled,
  onClick,
}: FloatButtonProps) {
  const classes = ["sim-fb"];
  if (active) classes.push("sim-fb--active");
  if (dashed) classes.push("sim-fb--dashed");
  if (small) classes.push("sim-fb--small");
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
