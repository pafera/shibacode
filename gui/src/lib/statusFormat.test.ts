import {
  fmtTokens,
  formatDuration,
  formatTurnSummary,
  providerLabel,
  estimateOutputTokens,
  pushRateSample,
  windowRate,
  streamDeltaTokens,
  type RateSample,
  ctxColor,
  capabilityColor,
  lightenPalette,
  type PillPalette,
} from "./statusFormat";
import { mixColors, relativeLuminance, readableTextColor } from "../theme/uiTheme";

// Sentinel palette: each role gets a distinct marker so the color-mapping
// assertions below verify which slot a tier/threshold selects, independent of
// any theme's actual hex values.
const P: PillPalette = {
  error: "E",
  warning: "W",
  info: "I",
  success: "S",
  inactive: "N",
  user: "U",
  assistant: "A",
  thinking: "T",
  system: "Y",
};

test("fmtTokens matches the TUI fmt_tokens buckets", () => {
  expect(fmtTokens(999)).toBe("999");
  expect(fmtTokens(4567)).toBe("4.6k");
  expect(fmtTokens(42000)).toBe("42k");
  expect(fmtTokens(1_500_000)).toBe("1.5M");
  expect(fmtTokens(0)).toBe("0");
});

test("formatDuration switches to H:MM:SS past an hour", () => {
  expect(formatDuration(65)).toBe("1:05");
  expect(formatDuration(5)).toBe("0:05");
  expect(formatDuration(3725)).toBe("1:02:05");
});

test("providerLabel strips scheme, trailing slash, and path", () => {
  expect(providerLabel("https://api.openrouter.ai/v1")).toBe("api.openrouter.ai");
  expect(providerLabel("http://localhost:8080/")).toBe("localhost:8080");
  expect(providerLabel("localhost:8080")).toBe("localhost:8080");
});

test("estimateOutputTokens approximates ~4 chars per token", () => {
  expect(estimateOutputTokens("")).toBe(0);
  expect(estimateOutputTokens("abcd")).toBe(1);
  expect(estimateOutputTokens("abcde")).toBe(2);
});

test("ctxColor follows the five-stage gradient (blue→green→yellow→orange→red)", () => {
  expect(ctxColor(0, P)).toBe(P.user);       // blue 0
  expect(ctxColor(15, P)).toBe(P.user);      // blue <20
  expect(ctxColor(20, P)).toBe(P.success);   // green 20
  expect(ctxColor(35, P)).toBe(P.success);   // green <40
  expect(ctxColor(40, P)).toBe(P.warning);   // yellow 40
  expect(ctxColor(55, P)).toBe(P.warning);   // yellow <60
  expect(ctxColor(60, P)).toBe(P.assistant); // orange 60
  expect(ctxColor(75, P)).toBe(P.assistant); // orange <80
  expect(ctxColor(80, P)).toBe(P.error);     // red 80
  expect(ctxColor(100, P)).toBe(P.error);    // red 100
});

test("capabilityColor maps tiers and defaults to success", () => {
  expect(capabilityColor("frontier", P)).toBe(P.user);
  expect(capabilityColor("normal", P)).toBe(P.success);
  expect(capabilityColor("flash", P)).toBe(P.assistant);
  expect(capabilityColor("outdated", P)).toBe(P.error);
  expect(capabilityColor("???", P)).toBe(P.success);
});

test("lightenPalette tints deep light-theme slots into pale, black-text pills", () => {
  // A light theme's slots are deep (they read as foreground text on near-white).
  const deep: PillPalette = {
    error: "#d20f39",
    warning: "#a56915",
    info: "#179299",
    success: "#388a2a",
    inactive: "#858899",
    user: "#1e66f5",
    assistant: "#c4500a",
    thinking: "#8839ef",
    system: "#a56915",
  };
  const pale = lightenPalette(deep);
  for (const role of Object.keys(deep) as (keyof PillPalette)[]) {
    // Each pill background gets lighter…
    expect(relativeLuminance(pale[role])).toBeGreaterThan(relativeLuminance(deep[role]));
    // …enough that the pill's auto-picked text turns black, not white.
    expect(readableTextColor(pale[role])).toBe("#020617");
  }
});

test("mixColors lightens inactive slot toward white at the same ratio used by the CTX bar", () => {
  // Simulates the StatusBar logic: ctxTrackBg = mixColors(slot.inactive, "#ffffff", 0.25)
  const inactive = "#858899";
  const lightened = mixColors(inactive, "#ffffff", 0.25);
  // Should be noticeably lighter than the original
  expect(relativeLuminance(lightened)).toBeGreaterThan(relativeLuminance(inactive));
  // Should still be a grey (R≈G≈B), not shifted hue:
  const rgb = lightened.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i);
  expect(rgb).not.toBeNull();
  if (rgb) {
    const [r, g, b] = [parseInt(rgb[1], 16), parseInt(rgb[2], 16), parseInt(rgb[3], 16)];
    expect(Math.abs(r - g)).toBeLessThanOrEqual(3);
    expect(Math.abs(g - b)).toBeLessThanOrEqual(5);
  }
});

// The line must read identically to the TUI's `TurnSummary::line` — same
// buckets, same truncation, same segments — or the two frontends price the
// same turn differently.
test("formatTurnSummary matches the TUI turn receipt", () => {
  expect(
    formatTurnSummary({
      elapsedMs: 83_000,
      promptTokens: 46_200,
      cachedPromptTokens: 37_884,
      completionTokens: 1_200,
      costMillicents: 412,
    })
  ).toBe("1:23 · 46k in (82% cached) / 1.2k out · $0.0041");
});

test("formatTurnSummary drops the cost segment for an unpriced provider", () => {
  expect(
    formatTurnSummary({
      elapsedMs: 4_000,
      promptTokens: 900,
      cachedPromptTokens: 0,
      completionTokens: 12,
      costMillicents: null,
    })
  ).toBe("0:04 · 900 in / 12 out");
});

test("formatTurnSummary keeps two decimals once a turn costs a cent or more", () => {
  expect(
    formatTurnSummary({
      elapsedMs: 1_000,
      promptTokens: 1_000,
      cachedPromptTokens: 0,
      completionTokens: 10,
      costMillicents: 250_000,
    })
  ).toBe("0:01 · 1.0k in / 10 out · $2.50");
});

test("windowRate divides by the time actually spent streaming", () => {
  const s: RateSample[] = [];
  // 10 chunks of 10 tokens, 100ms apart: 100 tokens over 0.9s of gaps plus the
  // 0.1s trailing tail = 100/s.
  for (let i = 0; i < 10; i++) pushRateSample(s, 10, 1000 + i * 100);
  expect(windowRate(s, 2000)).toBe(100);
});

test("windowRate ignores a tool-call gap inside the window", () => {
  const s: RateSample[] = [];
  // One burst, a 4s pause (tool call), then a second burst at the same speed.
  for (let i = 0; i < 5; i++) pushRateSample(s, 10, 1000 + i * 100);
  for (let i = 0; i < 5; i++) pushRateSample(s, 10, 5400 + i * 100);
  // 100 tokens; 0.8s of chunk gaps + 1s of capped pause + 0.1s tail = ~53/s.
  // The pause is capped at MAX_STREAM_GAP_MS instead of counting all 4s.
  expect(windowRate(s, 5900)).toBe(53);
});

test("windowRate decays while the stream is stalled, then hits 0", () => {
  const s: RateSample[] = [];
  pushRateSample(s, 100, 1000);
  pushRateSample(s, 100, 2000);
  // 3s since the last chunk: the uncapped tail drags 200 tokens down.
  expect(windowRate(s, 5000)).toBe(50);
  // Past the 10s window every sample has aged out.
  expect(windowRate(s, 20000)).toBe(0);
});

test("windowRate is 0 before the first chunk", () => {
  expect(windowRate([], 1000)).toBe(0);
});

test("pushRateSample evicts samples older than the window", () => {
  const s: RateSample[] = [];
  pushRateSample(s, 1, 0);
  pushRateSample(s, 1, 1000);
  pushRateSample(s, 1, 14000);
  expect(s).toEqual([{ t: 14000, n: 1 }]);
});

test("streamDeltaTokens sizes an extension and restarts on the tool-call flush", () => {
  const a = "x".repeat(40);
  expect(streamDeltaTokens("", a)).toBe(10);
  expect(streamDeltaTokens(a, a + "x".repeat(40))).toBe(10);
  // The stream flushes to "" at a tool call; that is a new segment, not -10.
  expect(streamDeltaTokens(a, "")).toBe(0);
  expect(streamDeltaTokens(a, "y".repeat(8))).toBe(2);
});
