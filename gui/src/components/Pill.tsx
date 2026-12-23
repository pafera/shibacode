import { useState } from "react";
import { readableTextColor } from "../theme/uiTheme";

export interface PillAnimation {
  keyframes: string; // the full @keyframes CSS text to inject
  name: string;      // the animation name to reference in `animation:`
}

// `sm` is the status-bar/metrics pill; `md` is the sidebar's, where the pill is
// itself the click target and needs the padding to be easy to hit.
const PILL_SIZES = {
  sm: { borderRadius: 4, padding: "2px 6px", fontSize: 10, lineHeight: "14px" },
  md: { borderRadius: 5, padding: "4px 8px", fontSize: 11, lineHeight: "16px" },
} as const;

export type PillSize = keyof typeof PILL_SIZES;

// A pill: a theme-slot background with an automatically-contrasting text color.
interface PillProps {
  bg: string;
  children: React.ReactNode;
  onClick?: () => void;
  animate?: PillAnimation;
  size?: PillSize;
}

export function Pill({ bg, children, onClick, animate, size = "sm" }: PillProps) {
  const [hovered, setHovered] = useState(false);
  const isClickable = onClick !== undefined;
  return (
    <span
      onClick={onClick}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      role={isClickable ? "button" : undefined}
      tabIndex={isClickable ? 0 : undefined}
      onKeyDown={
        isClickable
          ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } }
          : undefined
      }
      style={{
        // An inline-flex box, not a plain inline span: an inline box's painted
        // background is its font's content area, and WebKitGTK can report zero
        // ascent/descent for a face (see lib/fonts.ts). Under such a font the
        // background collapsed to the 4px of vertical padding and the text
        // spilled out over it. A flex container's height comes from its line
        // box instead, so the pill stays 14px + padding on every platform.
        display: "inline-flex",
        alignItems: "center",
        background: hovered ? "var(--ui-hover-bg)" : (animate ? undefined : bg),
        animation: !hovered && animate ? `${animate.name} 2s ease-in-out infinite` : undefined,
        color: hovered ? "var(--ui-hover-text)" : readableTextColor(bg),
        ...PILL_SIZES[size],
        fontWeight: 600,
        whiteSpace: "nowrap",
        cursor: isClickable ? "pointer" : undefined,
      }}
    >
      {animate && <style dangerouslySetInnerHTML={{ __html: animate.keyframes }} />}
      {children}
    </span>
  );
}
