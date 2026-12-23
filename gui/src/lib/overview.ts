// Pure helpers for the Overview (tab Mission Control) view, unit-testable in
// isolation. Nothing here touches React, the store, or Tauri.

import type { Project, Tab, TabKind, ViewMessage } from "../types";

import { baseName } from "./path";

// Column count for an even-ish grid (Mission Control style): ceil(sqrt(N))
// keeps rows/columns balanced instead of one long strip.
//   1 -> 1   2 -> 2   3 -> 2   4 -> 2   5 -> 3   9 -> 3   10 -> 4
// Always >= 1, so callers can `repeat(cols, 1fr)` safely.
export function overviewGridColumns(count: number): number {
  if (count <= 1) return 1;
  return Math.ceil(Math.sqrt(count));
}

// Cwd -> human project name, mirroring the Sidebar: registered name, else the
// final path segment, else the raw cwd.
export function projectNameForCwd(cwd: string, projects: Project[]): string {
  return projects.find((p) => p.cwd === cwd)?.name ?? baseName(cwd);
}

// Render-ready description of one open tab. `subtitle` is the secondary line:
// first-prompt preview for a conversation, cwd basename for a terminal, null
// for settings.
export interface TabDescriptor {
  tabId: string;
  kind: TabKind;
  projectName: string;
  title: string;
  subtitle: string | null;
}

export function describeTab(tab: Tab, projects: Project[]): TabDescriptor {
  const projectName = projectNameForCwd(tab.cwd, projects);
  let subtitle: string | null;
  if (tab.kind === "conversation") {
    subtitle = tab.fullPreview ?? null;
  } else if (tab.kind === "terminal") {
    subtitle = baseName(tab.cwd);
  } else {
    subtitle = null;
  }
  return { tabId: tab.id, kind: tab.kind, projectName, title: tab.title, subtitle };
}

// One-glyph badge per tab kind, so a block reads its type at a glance.
export function tabKindGlyph(kind: TabKind): string {
  switch (kind) {
    case "conversation":
      return "◈";
    case "terminal":
      return "›_";
    case "settings":
      return "⚙";
  }
}

// Live text thumbnail for a conversation tab: compact role-prefixed transcript
// plus any in-progress streamed text, tail-truncated to maxLines.
export function conversationSnapshotLines(
  messages: ViewMessage[],
  streaming: string,
  maxLines = 40,
): string[] {
  const lines: string[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      pushWrapped(lines, "› ", m.text);
    } else if (m.role === "assistant") {
      if (m.text.trim()) pushWrapped(lines, "", m.text);
      for (const call of m.tool_calls) lines.push(`⚙ ${call.name}`);
    } else if (m.role === "tool") {
      // One summarized line: tool results are too noisy in full.
      const first = m.text.split("\n").find((l) => l.trim()) ?? "";
      if (first) lines.push(`  ${truncate(first, 80)}`);
    }
    // system messages skipped: chrome, not content.
  }
  if (streaming.trim()) pushWrapped(lines, "", streaming);
  return lines.slice(-maxLines);
}

// Split a block of text into lines, prefixing only the first with `prefix` and
// indenting continuation lines so multi-line messages stay visually grouped.
export function pushWrapped(out: string[], prefix: string, text: string): void {
  const parts = text.split("\n");
  parts.forEach((part, i) => {
    out.push(i === 0 ? `${prefix}${part}` : `  ${part}`);
  });
}

export function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
