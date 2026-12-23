import { useHover } from "../hooks/useHover";
import { readableTextColor } from "../theme/uiTheme";
import { Tooltip } from "./Tooltip";

/** Dialog action button: colored chip, `bg` is resting color, text contrast-chosen; disabled falls back to neutral surface. */
export function DialogButton({
  bg,
  onClick,
  disabled = false,
  children,
  title,
  ariaLabel,
  autoFocus = false,
  style,
}: {
  bg: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  children: React.ReactNode;
  title?: string;
  /** Accessible name for icon-only buttons (the title now renders as a Tooltip, not a native attribute). */
  ariaLabel?: string;
  autoFocus?: boolean;
  style?: React.CSSProperties;
}) {
  const [hov, hovH] = useHover();
  const resting = disabled ? "var(--ui-control-surface)" : bg;
  const fg = disabled
    ? "var(--ui-text-dim)"
    : hov
      ? "var(--ui-hover-text)"
      : readableTextColor(bg);
  return (
    <Tooltip content={title}>
      <button
        data-autofocus={autoFocus || undefined}
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel}
        {...hovH}
        style={{
          background: hov && !disabled ? "var(--ui-hover-bg)" : resting,
          color: fg,
          border: hov && !disabled ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
          borderRadius: 4,
          padding: "6px 14px",
          cursor: disabled ? "default" : "pointer",
          fontFamily: "var(--ui-mono)",
          fontSize: 12,
          ...style,
        }}
      >
        {children}
      </button>
    </Tooltip>
  );
}
