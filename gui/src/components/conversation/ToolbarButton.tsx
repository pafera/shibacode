// The chip button the conversation toolbar's icons live in. Styled exactly like
// the buttons beside the prompt box: a solid fill from a theme slot, readable
// text on it, and a hover that swaps to the theme's hover pair — so both sets
// recolor together when the theme changes. Per-glyph hover micro animations
// live in TOOLBAR_CSS.

import { forwardRef } from "react";
import { Tooltip } from "../Tooltip";
import { readableTextColor, resolveUiThemeColors, type ResolvedUiColors } from "../../theme/uiTheme";
import { useThemeStore } from "../../stores/theme";
import { toolbarColor, type ToolbarColorKey } from "./toolbarIcons";

// The live theme, resolved once per toolbar render.
export function useToolbarColors(): ResolvedUiColors {
  return resolveUiThemeColors(useThemeStore((s) => s.appearance));
}

export const TOOLBAR_CSS = `
.sc-tbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  flex-shrink: 0;
  border-radius: 4px;
  cursor: pointer;
  font-family: var(--ui-mono);
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}
.sc-tbtn:focus-visible { outline: 2px solid var(--ui-accent-primary); outline-offset: 2px; }
.sc-tbtn svg path, .sc-tbtn svg circle, .sc-tbtn svg rect, .sc-tbtn svg g {
  transform-box: fill-box;
  transform-origin: center;
}
.sc-tbsep {
  width: 1px;
  height: 15px;
  flex-shrink: 0;
  background: var(--chrome-border);
  opacity: 0.75;
  margin: 0 1px;
}

@media (prefers-reduced-motion: no-preference) {
  @keyframes sc-wave  { 0%, 100% { opacity: 0.3 } 50% { opacity: 1 } }
  @keyframes sc-wag   { 0%, 100% { transform: rotate(0) } 25% { transform: rotate(-13deg) } 75% { transform: rotate(13deg) } }
  @keyframes sc-blink { 0%, 100% { opacity: 1 } 50% { opacity: 0.2 } }
  @keyframes sc-pulse { 0%, 100% { transform: scale(1); opacity: 1 } 50% { transform: scale(0.82); opacity: 0.55 } }
  @keyframes sc-nudge { 0%, 100% { transform: translateX(0) } 50% { transform: translateX(-2px) } }
  @keyframes sc-nudge-r { 0%, 100% { transform: translateX(0) } 50% { transform: translateX(2px) } }
  @keyframes sc-down  { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(2.2px) } }
  @keyframes sc-up    { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-2.2px) } }
  @keyframes sc-flash { 0%, 100% { opacity: 1 } 42% { opacity: 0.2 } 56% { opacity: 1 } }
  @keyframes sc-eye   { 0%, 84%, 100% { transform: scaleY(1) } 92% { transform: scaleY(0.12) } }
  @keyframes sc-rise  { 0% { transform: scaleY(0.3) } 55%, 100% { transform: scaleY(1) } }
  @keyframes sc-tilt  { 0%, 100% { transform: rotate(0) } 30% { transform: rotate(-9deg) } 70% { transform: rotate(9deg) } }
  @keyframes sc-shake { 0%, 100% { transform: translateX(0) } 20% { transform: translateX(-1.6px) } 40% { transform: translateX(1.6px) } 60% { transform: translateX(-1px) } 80% { transform: translateX(1px) } }
  @keyframes sc-spin  { to { transform: rotate(360deg) } }
  @keyframes sc-draw  { 0% { stroke-dashoffset: 22 } 60%, 100% { stroke-dashoffset: 0 } }
  @keyframes sc-pop   { 0%, 100% { transform: scale(1) } 45% { transform: scale(1.13) } }
  @keyframes sc-sl    { 0%, 100% { transform: translateX(0) } 50% { transform: translateX(-1.6px) } }
  @keyframes sc-sr    { 0%, 100% { transform: translateX(0) } 50% { transform: translateX(1.6px) } }
  @keyframes sc-coin  { 0%, 100% { transform: scaleX(1) } 50% { transform: scaleX(-1) } }

  .sc-tbtn:hover .ic-w1      { animation: sc-wave 0.9s ease-in-out infinite; }
  .sc-tbtn:hover .ic-w2      { animation: sc-wave 0.9s ease-in-out 0.18s infinite; }
  .sc-tbtn:hover .ic-wag     { animation: sc-wag 0.7s ease-in-out infinite; }
  .sc-tbtn:hover .ic-blink   { animation: sc-blink 0.8s steps(1, end) infinite; }
  .sc-tbtn:hover .ic-pulse   { animation: sc-pulse 1.1s ease-in-out infinite; }
  .sc-tbtn:hover .ic-nudge   { animation: sc-nudge 0.7s ease-in-out infinite; }
  .sc-tbtn:hover .ic-nudge-r { animation: sc-nudge-r 0.7s ease-in-out infinite; }
  .sc-tbtn:hover .ic-sq-down { animation: sc-down 0.8s ease-in-out infinite; }
  .sc-tbtn:hover .ic-sq-up   { animation: sc-up 0.8s ease-in-out infinite; }
  .sc-tbtn:hover .ic-flash   { animation: sc-flash 0.6s ease-in-out infinite; }
  .sc-tbtn:hover .ic-eye     { animation: sc-eye 2.2s ease-in-out infinite; }
  .sc-tbtn:hover .ic-tilt    { animation: sc-tilt 1.2s ease-in-out infinite; }
  .sc-tbtn:hover .ic-shake   { animation: sc-shake 0.5s ease-in-out infinite; }
  .sc-tbtn:hover .ic-spin    { animation: sc-spin 1.6s linear infinite; }
  .sc-tbtn:hover .ic-pop     { animation: sc-pop 0.9s ease-in-out infinite; }
  .sc-tbtn:hover .ic-spread-l { animation: sc-sl 0.8s ease-in-out infinite; }
  .sc-tbtn:hover .ic-spread-r { animation: sc-sr 0.8s ease-in-out infinite; }
  .sc-tbtn:hover .ic-coin    { animation: sc-coin 1.4s ease-in-out infinite; }
  .sc-tbtn:hover .ic-bar1    { animation: sc-rise 1s ease-out infinite; }
  .sc-tbtn:hover .ic-bar2    { animation: sc-rise 1s ease-out 0.1s infinite; }
  .sc-tbtn:hover .ic-bar3    { animation: sc-rise 1s ease-out 0.2s infinite; }

  /* Pivots that are not the glyph's own bounding-box centre. */
  .sc-tbtn:hover .ic-hand { animation: sc-spin 4s linear infinite; }
  .sc-tbtn .ic-hand { transform-box: view-box; transform-origin: 12px 12px; }
  .sc-tbtn .ic-beam { transform-box: view-box; transform-origin: 12px 6.6px; }
  .sc-tbtn:hover .ic-beam { animation: sc-tilt 1.4s ease-in-out infinite; }
  .sc-tbtn .ic-bar1, .sc-tbtn .ic-bar2, .sc-tbtn .ic-bar3 { transform-origin: bottom; }
  .sc-tbtn .ic-draw { stroke-dasharray: 22; }
  .sc-tbtn:hover .ic-draw { animation: sc-draw 1.1s ease-out infinite; }
}
`;

interface ToolbarButtonProps {
  title: string;
  colorKey: ToolbarColorKey;
  colors: ResolvedUiColors;
  hovered: boolean;
  hoverHandlers: { onMouseEnter: () => void; onMouseLeave: () => void };
  onClick: () => void;
  children: React.ReactNode;
}

export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(function ToolbarButton(
  { title, colorKey, colors, hovered, hoverHandlers, onClick, children },
  ref,
) {
  const c = toolbarColor(colorKey, colors);
  return (
    <Tooltip content={title} placement="top">
      <button
        ref={ref}
        type="button"
        className="sc-tbtn"
        aria-label={title}
        onClick={onClick}
        {...hoverHandlers}
        style={{
          background: hovered ? "var(--ui-hover-bg)" : c,
          color: hovered ? "var(--ui-hover-text)" : readableTextColor(c),
          border: hovered ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
        }}
      >
        {children}
      </button>
    </Tooltip>
  );
});
