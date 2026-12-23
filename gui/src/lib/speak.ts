// Strip markdown formatting from text for TTS, as the TUI's speech does.
export function stripMarkdown(text: string): string {
  let s = text;
  s = s.replace(/```[\s\S]*?```/g, ""); // fenced code blocks
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"); // links, keep text
  s = s.replace(/https?:\/\/\S+/g, ""); // bare URLs
  s = s.replace(/`/g, "");
  s = s.replace(/[*_]/g, ""); // emphasis markers
  s = s
    .split("\n")
    .map((line) => line.replace(/^#+\s*/, "").replace(/^[-*+]\s+/, "")) // headings, list markers
    .join("\n");
  s = s.replace(/\s+/g, " ").trim();
  return s;
}

// shouldSpeak() lives inline in ConversationPane.tsx, not here.
