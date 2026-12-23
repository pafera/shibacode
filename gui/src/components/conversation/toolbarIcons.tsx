// Custom SVG glyphs + per-action color identity for the conversation toolbar.
// Emoji were platform-dependent and all-one-color; these are stroke icons on a
// 24x24 grid, each chip filled from a theme slot so the eye can land on one
// without reading tooltips.

import type { UiColorKey } from "../../theme/types";
import type { ResolvedUiColors } from "../../theme/uiTheme";

// One entry per toolbar button, naming the theme slot it borrows its color
// from. Slots — not fixed hexes — so a chip recolors with the chosen theme the
// same way the composer's buttons do; the groups the separators draw never
// repeat a slot inside themselves.
export const TOOLBAR_SLOTS = {
  sound:             "status_waiting",
  speak:             "role_thinking",
  mcp:               "status_favorite",
  tools:             "role_system",
  branches:          "accent_selected",
  provider:          "accent_primary",
  subagent:          "role_assistant",
  fallback:          "status_info",
  secondaryFallback: "role_thinking",
  vision:            "accent_selected",
  compaction:        "tool_edit",
  parallel:          "status_favorite",
  lsp:               "status_info",
  timeLimit:         "status_waiting",
  trustedDirs:       "tool_edit",
  permRules:         "role_user",
  turns:             "status_info",
  cost:              "status_favorite",
  errors:            "status_error",
  off:               "status_inactive",
} satisfies Record<string, UiColorKey>;

export type ToolbarColorKey = keyof typeof TOOLBAR_SLOTS;

export function toolbarColor(key: ToolbarColorKey, colors: ResolvedUiColors): string {
  return colors[TOOLBAR_SLOTS[key]];
}

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function VolumeIcon({ on }: { on: boolean }) {
  return (
    <Svg>
      <path d="M4 9.3h3.3L11.6 5.8v12.4L7.3 14.7H4z" />
      {on ? (
        <>
          <path className="ic-w1" d="M14.8 9.6a3.4 3.4 0 0 1 0 4.8" />
          <path className="ic-w2" d="M17.4 7.2a7 7 0 0 1 0 9.6" />
        </>
      ) : (
        <g className="ic-shake">
          <path d="M15.4 9.9l4.6 4.2" />
          <path d="M20 9.9l-4.6 4.2" />
        </g>
      )}
    </Svg>
  );
}

export function SpeakIcon({ on }: { on: boolean }) {
  return (
    <Svg>
      <rect x="2.6" y="4.2" width="12.4" height="9.4" rx="2.3" />
      <path d="M6.4 13.6v3.6l3.8-3.6" />
      <circle cx="5.8" cy="8.9" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="8.8" cy="8.9" r="0.85" fill="currentColor" stroke="none" />
      <circle cx="11.8" cy="8.9" r="0.85" fill="currentColor" stroke="none" />
      {on ? (
        <>
          <path className="ic-w1" d="M18.1 9.6a3.2 3.2 0 0 1 0 4.4" />
          <path className="ic-w2" d="M20.4 7.6a6.3 6.3 0 0 1 0 8.4" />
        </>
      ) : (
        <g className="ic-shake">
          <path d="M18 10l3.6 3.6" />
          <path d="M21.6 10 18 13.6" />
        </g>
      )}
    </Svg>
  );
}

export function PlugIcon() {
  return (
    <Svg>
      <g className="ic-blink">
        <path d="M8.6 3.4v4.3" />
        <path d="M14.4 3.4v4.3" />
      </g>
      <path d="M6.2 7.7h10.6v3a5.3 5.3 0 0 1-10.6 0z" />
      <path d="M11.5 16v4.6" />
    </Svg>
  );
}

export function WrenchIcon() {
  return (
    <Svg>
      <g className="ic-wag">
        <path d="M14.6 6.4a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z" />
      </g>
    </Svg>
  );
}

export function ForkIcon() {
  return (
    <Svg>
      <circle cx="6" cy="6" r="2.6" />
      <circle cx="18" cy="6" r="2.6" />
      <circle cx="12" cy="18.2" r="2.6" />
      <path className="ic-draw" d="M18 8.6v1.9a1.6 1.6 0 0 1-1.6 1.6H7.6A1.6 1.6 0 0 1 6 10.5V8.6" />
      <path d="M12 12.1v3.5" />
    </Svg>
  );
}

export function ChipIcon() {
  return (
    <Svg>
      <rect x="5" y="5" width="14" height="14" rx="2.4" />
      <rect className="ic-pulse" x="9.2" y="9.2" width="5.6" height="5.6" rx="1.2" />
      <g className="ic-blink">
        <path d="M9.4 2.6V5" />
        <path d="M14.6 2.6V5" />
        <path d="M9.4 19v2.4" />
        <path d="M14.6 19v2.4" />
        <path d="M2.6 9.4H5" />
        <path d="M2.6 14.6H5" />
        <path d="M19 9.4h2.4" />
        <path d="M19 14.6h2.4" />
      </g>
    </Svg>
  );
}

export function BotIcon() {
  return (
    <Svg>
      <path d="M12 5.6V3.4" />
      <circle className="ic-blink" cx="12" cy="2.6" r="0.9" />
      <rect x="4" y="5.6" width="16" height="12.4" rx="2.6" />
      <path d="M2 11.2v2.4" />
      <path d="M22 11.2v2.4" />
      <path className="ic-eye" d="M9.2 10.6v2.4" />
      <path className="ic-eye" d="M14.8 10.6v2.4" />
      <path d="M9.4 20.6h5.2" />
    </Svg>
  );
}

export function ReturnIcon() {
  return (
    <Svg>
      <g className="ic-nudge">
        <path d="M20 19.4v-6.2a4 4 0 0 0-4-4H5" />
        <path d="M9.2 13.4 4.6 9.2 9.2 5" />
      </g>
    </Svg>
  );
}

export function RepeatIcon() {
  return (
    <Svg>
      <g className="ic-nudge">
        <path d="M16.6 2.8 20.6 6.6l-4 3.8" />
        <path d="M3.4 11.6v-1a4 4 0 0 1 4-4h13.2" />
      </g>
      <g className="ic-nudge-r">
        <path d="M7.4 21.2 3.4 17.4l4-3.8" />
        <path d="M20.6 12.4v1a4 4 0 0 1-4 4H3.4" />
      </g>
    </Svg>
  );
}

export function EyeIcon() {
  return (
    <Svg>
      <path d="M2.2 12S6 5.8 12 5.8 21.8 12 21.8 12 18 18.2 12 18.2 2.2 12 2.2 12z" />
      <circle className="ic-eye" cx="12" cy="12" r="2.7" />
    </Svg>
  );
}

export function CompressIcon() {
  return (
    <Svg>
      <path d="M3.6 12h16.8" />
      <g className="ic-sq-down">
        <path d="M12 3v5.4" />
        <path d="M8.9 5.6 12 8.7l3.1-3.1" />
      </g>
      <g className="ic-sq-up">
        <path d="M12 21v-5.4" />
        <path d="M8.9 18.4 12 15.3l3.1 3.1" />
      </g>
    </Svg>
  );
}

export function BoltIcon() {
  return (
    <Svg>
      <path className="ic-flash" d="M13.4 2.4 4.6 13.4h6.2l-1.2 8.2 8.8-11h-6.2z" />
    </Svg>
  );
}

export function BracketsIcon() {
  return (
    <Svg>
      <path className="ic-spread-l" d="M8.4 6.6 3.8 12l4.6 5.4" />
      <path className="ic-spread-r" d="M15.6 6.6 20.2 12l-4.6 5.4" />
      <path d="M13.4 4.4 10.6 19.6" />
    </Svg>
  );
}

export function ClockIcon() {
  return (
    <Svg>
      <circle cx="12" cy="12" r="8.8" />
      <path className="ic-hand" d="M12 7.2V12l3.2 2" />
    </Svg>
  );
}

export function ShieldIcon() {
  return (
    <Svg>
      <g className="ic-pop">
        <path d="M12 2.8 4.8 5.7v5.4c0 4.5 3.1 8 7.2 9.1 4.1-1.1 7.2-4.6 7.2-9.1V5.7z" />
        <path d="M9 11.9l2.2 2.2 4-4.2" />
      </g>
    </Svg>
  );
}

export function ScalesIcon() {
  return (
    <Svg>
      <path d="M12 4.2v16.4" />
      <path d="M7.4 20.6h9.2" />
      <g className="ic-beam">
        <path d="M12 6.6 5.6 8.2" />
        <path d="M12 6.6l6.4 1.6" />
        <path d="M5.6 8.2 2.8 13.8h5.6z" />
        <path d="M18.4 8.2 15.6 13.8h5.6z" />
      </g>
      <circle cx="12" cy="4.4" r="1.4" />
    </Svg>
  );
}

export function ChartIcon() {
  return (
    <Svg>
      <path d="M3.4 20.4h17.2" />
      <path className="ic-bar1" d="M6.6 20.4v-6" />
      <path className="ic-bar2" d="M12 20.4V6.6" />
      <path className="ic-bar3" d="M17.4 20.4v-9.4" />
    </Svg>
  );
}

export function CoinIcon() {
  return (
    <Svg>
      <g className="ic-coin">
        <circle cx="12" cy="12" r="8.8" />
        <path d="M14.6 9c-.5-.9-1.4-1.4-2.6-1.4-1.5 0-2.6.9-2.6 2.1 0 2.7 5.4 1.6 5.4 4.4 0 1.3-1.2 2.2-2.8 2.2-1.3 0-2.3-.5-2.9-1.5" />
        <path d="M12 6v12" />
      </g>
    </Svg>
  );
}

export function AlertIcon() {
  return (
    <Svg>
      <g className="ic-shake">
        <path d="M10.4 4 2.4 17.9a1.8 1.8 0 0 0 1.6 2.7h16a1.8 1.8 0 0 0 1.6-2.7L13.6 4a1.8 1.8 0 0 0-3.2 0z" />
        <path d="M12 9.4v4.2" />
        <path d="M12 17.1h.01" />
      </g>
    </Svg>
  );
}
