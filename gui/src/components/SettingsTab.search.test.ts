import { describe, it, expect } from "vitest";
import { sectionMatches } from "./SettingsTab";

describe("settings search filter (US-5)", () => {
  it("shows everything when the box is empty or whitespace", () => {
    expect(sectionMatches("SOUND", "audio chime", "")).toBe(true);
    expect(sectionMatches("SOUND", "audio chime", "   ")).toBe(true);
  });

  it("matches a keyword the label does not contain", () => {
    // The point of the keyword list: nobody searches for the word "SOUND"
    // when what they want is to silence a chime.
    expect(sectionMatches("SOUND", "sound audio notification chime volume voice", "chime")).toBe(true);
  });

  it("is case-insensitive and matches substrings", () => {
    expect(sectionMatches("HOTKEYS", "keybindings shortcuts", "SHORTCUT")).toBe(true);
  });

  it("narrows on a second term rather than widening", () => {
    const label = "TERMINAL FONT SIZE";
    const keywords = "terminal font size text console points";
    expect(sectionMatches(label, keywords, "terminal size")).toBe(true);
    // "terminal" alone would match; "zoom" must veto it.
    expect(sectionMatches(label, keywords, "terminal zoom")).toBe(false);
  });

  it("hides a section nothing matches", () => {
    expect(sectionMatches("ZOOM", "zoom scale", "keyboard")).toBe(false);
  });
});
