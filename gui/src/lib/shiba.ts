// Pure helpers for the GUI `/shiba` coat selector, shared by ConversationPane
// (which parses the command and persists) and Composer (which renders the coat).
// The persisted design string is the same one the TUI writes, so a coat picked
// in the GUI carries over to the TUI in the same cwd.

import type { ShibaCoat } from "../components/ShibaHead";

// A persisted shiba selection: the four coats (a..d) or off (hidden).
export type ShibaDesign = "a" | "b" | "c" | "d" | "off";

const COATS: Record<"a" | "b" | "c" | "d", ShibaCoat> = {
  a: "black",
  b: "white",
  c: "orange",
  d: "sesame",
};
const LABELS: Record<"a" | "b" | "c" | "d", string> = {
  a: "Black",
  b: "White",
  c: "Orange",
  d: "Sesame",
};
const NUMBERS: Record<"a" | "b" | "c" | "d", number> = { a: 1, b: 2, c: 3, d: 4 };

// Map a /shiba <arg> token to a design, or null if unrecognized. Accepts
// number (1..4), letter (a..d, case-insensitive), and off/0.
export function parseShibaArg(arg: string): ShibaDesign | null {
  switch (arg.trim().toLowerCase()) {
    case "1":
    case "a":
      return "a";
    case "2":
    case "b":
      return "b";
    case "3":
    case "c":
      return "c";
    case "4":
    case "d":
      return "d";
    case "0":
    case "off":
      return "off";
    default:
      return null;
  }
}

// Coat for a persisted design; null hides the head. Unrecognized values fall
// back to orange so the head still shows.
export function coatFor(design: string): ShibaCoat | null {
  if (design === "off") return null;
  return COATS[design as "a" | "b" | "c" | "d"] ?? "orange";
}

// Confirmation line, e.g. "shiba: 1 (Black)" or "shiba: off".
export function shibaAck(design: ShibaDesign): string {
  if (design === "off") return "shiba: off";
  return `shiba: ${NUMBERS[design]} (${LABELS[design]})`;
}

// Forms /shiba accepts, for the error ack on a bad argument.
export const SHIBA_USAGE = "expected 1..4 (Black, White, Orange, Sesame) or 'off'";
