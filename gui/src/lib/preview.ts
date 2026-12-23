// Truncate `text` to its first `n` lines. Strips one trailing newline before
// counting so "a\nb\n" reads as 2 lines, not 3.
export function firstLines(text: string, n: number): { preview: string; truncated: boolean } {
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = body.split("\n");
  const truncated = lines.length > n;
  const preview = truncated ? lines.slice(0, n).join("\n") : body;
  return { preview, truncated };
}
