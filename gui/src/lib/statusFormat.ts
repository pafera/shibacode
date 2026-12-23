// Pure formatting + theme helpers for the status bar, shared with the TUI's
// look. Pure so the color/format
// logic is unit-testable without rendering.

import { mixColors, type ResolvedUiColors } from "../theme/uiTheme";

// Status bar pill colors, derived from the active theme's semantic slots
// (not the TUI's old hardcoded hexes) so pills track the user's preset. Each
// field names a role, not a literal hue.
export interface PillPalette {
  error: string; // red — agent-mode + missing-context warnings
  warning: string; // amber — recoverable errors, costs, IN·OUT
  info: string; // cyan — OpenRouter balance, LSP
  success: string; // green — active turn, recording
  inactive: string; // grey — the unfilled portion of the CTX bar
  user: string; // blue — connecting, idle, session totals
  assistant: string; // orange — idle voice pill
  thinking: string; // plum — branch + monthly totals
  system: string; // amber/tan — provider label
}

// Binds each pill role to a resolved theme slot matching the TUI's old hue.
export function pillPalette(c: ResolvedUiColors): PillPalette {
  return {
    error: c.status_error,
    warning: c.status_waiting,
    info: c.status_info,
    success: c.status_favorite,
    inactive: c.status_inactive,
    user: c.role_user,
    assistant: c.role_assistant,
    thinking: c.role_thinking,
    system: c.role_system,
  };
}

// Lighten a palette into pale pill backgrounds for light themes: light-theme
// slots are deep/saturated (tuned for foreground text), so used raw as a
// background they'd force white text instead of the TUI's black-on-light-chip
// look. Pill backgrounds only — never the CTX-bar foreground, which needs the
// deep slot to stay legible as text.
export function lightenPalette(p: PillPalette): PillPalette {
  const pale = (slot: string) => mixColors(slot, "#ffffff", 0.35);
  return {
    error: pale(p.error),
    warning: pale(p.warning),
    info: pale(p.info),
    success: pale(p.success),
    inactive: pale(p.inactive),
    user: pale(p.user),
    assistant: pale(p.assistant),
    thinking: pale(p.thinking),
    system: pale(p.system),
  };
}

// The TUI thinking spinner: a 10-frame braille cycle (one frame per 100ms).
export const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

// Compact token count: 4523 → "4.5k", 42000 → "42k",
// 1_500_000 → "1.5M", small values verbatim.
export function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.floor(n / 1_000)}k`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

// Duration as `M:SS` or `H:MM:SS`.
export function formatDuration(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const pad = (n: number) => String(n).padStart(2, "0");
  if (s >= 3600) return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
}

// The end-of-turn receipt:
// `1:23 · 46k in (82% cached) / 1.2k out · $0.0041`. Same wording and order as
// the TUI's, so a transcript reads the same in either frontend. Everything is
// stated in the terms the turn was billed in — prompt tokens over every
// round-trip with subagent spend folded in — because that is what the price
// was computed from.
export function formatTurnSummary(t: {
  elapsedMs: number;
  promptTokens: number;
  cachedPromptTokens: number;
  completionTokens: number;
  // Thousandths of a cent; `null` for an unpriced provider, where the cost
  // segment is dropped rather than shown as "$0.00".
  costMillicents: number | null;
}): string {
  // Truncates to whole seconds.
  const elapsed = formatDuration(Math.floor(t.elapsedMs / 1000));
  const cached =
    t.promptTokens > 0 && t.cachedPromptTokens > 0
      ? ` (${Math.min(100, Math.floor((t.cachedPromptTokens * 100) / t.promptTokens))}% cached)`
      : "";
  const cost = t.costMillicents == null ? "" : ` · ${formatDollarCost(t.costMillicents / 100_000)}`;
  return `${elapsed} · ${fmtTokens(t.promptTokens)} in${cached} / ${fmtTokens(t.completionTokens)} out${cost}`;
}

// Dollar cost: 4 decimals under a cent, 2 above — an agent
// turn routinely costs fractions of a cent, and "$0.00" is not a price.
export function formatDollarCost(dollars: number): string {
  return dollars < 0.01 ? `$${dollars.toFixed(4)}` : `$${dollars.toFixed(2)}`;
}

// Host/domain label for a server URL: trim a
// trailing slash, strip the scheme, take the first path segment.
export function providerLabel(url: string): string {
  const trimmed = url.replace(/\/+$/, "");
  const afterScheme = trimmed.replace(/^https?:\/\//, "");
  return afterScheme.split("/")[0] || afterScheme;
}

// Approximate output tokens from streamed text for the live TPS readout (wire
// carries chunks, not counts); snaps to the true value on the usage event.
export function estimateOutputTokens(streamed: string): number {
  return Math.ceil(streamed.length / 4);
}

// Color stages for the graphical CTX bar gradient, from empty to full.
export const CTX_COLOR_STAGES: { threshold: number; slot: keyof PillPalette }[] = [
  { threshold: 0, slot: "user" },      // blue (0–19%)
  { threshold: 20, slot: "success" },   // green (20–39%)
  { threshold: 40, slot: "warning" },   // yellow (40–59%)
  { threshold: 60, slot: "assistant" }, // orange (60–79%)
  { threshold: 80, slot: "error" },     // red (80–100%)
];

// CTX bar color, escalating as the context fills.
export function ctxColor(pct: number, p: PillPalette): string {
  // Walk stages in reverse: the last stage whose threshold is crossed wins.
  for (let i = CTX_COLOR_STAGES.length - 1; i >= 0; i--) {
    if (pct >= CTX_COLOR_STAGES[i].threshold) return p[CTX_COLOR_STAGES[i].slot];
  }
  return p.user;
}

// Model label color by capability tier.
export function capabilityColor(tier: string, p: PillPalette): string {
  switch (tier) {
    case "frontier":
      return p.user;
    case "flash":
      return p.assistant;
    case "outdated":
      return p.error;
    case "normal":
    default:
      return p.success;
  }
}

// Trailing window over which the live OUT/S and RSN/S rates are measured, so
// they track current speed and decay on a stall instead of reporting a
// turn-long average. Same window as the TUI.
export const RATE_WINDOW_MS = 10000;

// Longest gap between two streamed chunks still counted as generation time.
// A longer one is a tool call or a stalled connection, not slow decoding, so
// it is excluded from the denominator — otherwise dead time inside the window
// drags the rate far below the speed the model is actually streaming at.
export const MAX_STREAM_GAP_MS = 1000;

export interface RateSample {
  t: number;
  n: number;
}

// Append a token delta, evicting samples aged out of the window.
export function pushRateSample(samples: RateSample[], n: number, now: number): void {
  samples.push({ t: now, n });
  while (samples.length > 0 && now - samples[0].t > RATE_WINDOW_MS) samples.shift();
}

// Tokens/sec across the window, measured against the time actually spent
// streaming: interior gaps are capped at MAX_STREAM_GAP_MS so a tool call or a
// pause inside the window does not read as slow generation. The trailing gap is
// not capped — live, it is the tail of the current chunk; stopped, it decays the
// reading toward 0 before the samples age out. 0 before the first sample.
export function windowRate(samples: RateSample[], now: number): number {
  let tokens = 0;
  let activeMs = 0;
  let prev = 0;
  for (const s of samples) {
    if (now - s.t > RATE_WINDOW_MS) continue;
    tokens += s.n;
    if (prev) activeMs += Math.min(s.t - prev, MAX_STREAM_GAP_MS);
    prev = s.t;
  }
  if (!prev) return 0;
  activeMs += now - prev;
  // Floor the denominator so the first chunk of a turn reads as a plausible
  // rate instead of dividing a handful of tokens by ~0.
  return Math.round(tokens / Math.max(0.2, activeMs / 1000));
}

// Tokens added to a cumulative stream string since `prev`. The stream flushes to
// "" at every tool call, so anything that isn't an extension of `prev` counts as
// a fresh segment rather than a negative delta.
export function streamDeltaTokens(prev: string, cur: string): number {
  if (cur.startsWith(prev)) return estimateOutputTokens(cur) - estimateOutputTokens(prev);
  return estimateOutputTokens(cur);
}
