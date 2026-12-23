import { hostOS } from "./platform";

// chordMatches compares a KeyboardEvent to a chord string (e.g. "CmdOrCtrl+KeyW");
// formatChord renders one for display ("⌘W" on macOS, "Ctrl+KeyW" elsewhere).

// Chords are "CmdOrCtrl+KeyX", matching Cmd (macOS) or Ctrl (Linux/Windows).
// Plain-key chords (no CmdOrCtrl) not yet supported.
export function chordMatches(e: KeyboardEvent, chord: string | undefined): boolean {
  if (!chord) return false;
  if (chord.startsWith("CmdOrCtrl")) {
    if (!(e.metaKey || e.ctrlKey)) return false;
    const parts = chord.split("+");
    const codePart = parts[parts.length - 1];
    return e.code === codePart;
  }
  // Non-CmdOrCtrl chords are handled in the future (plain keys, etc.)
  return false;
}

// macOS: "CmdOrCtrl+KeyW" -> "⌘W". Other: -> "Ctrl+KeyW".
export function formatChord(chord: string): string {
  if (!chord) return "";
  // Strip KeyboardEvent.code prefixes (KeyW -> W, Digit1 -> 1, ArrowUp -> Up)
  const cleaned = chord.replace(/\+(Key|Digit|Arrow)/g, "+");
  if (hostOS() === "mac") {
    return cleaned.replace(/CmdOrCtrl\+/g, "⌘");
  }
  return cleaned.replace(/CmdOrCtrl/g, "Ctrl");
}
