// First line of a two-line tab title: first 5 words (punctuation and a/an/the stripped).
// fullPreview is the original text, kept for the tooltip.
export function makeTabTitle(preview: string): { line1: string; fullPreview: string } {
  const fullPreview = preview;
  const words = preview
    .replace(/[^\w\s']/g, '')   // strip punctuation, keep apostrophes
    .split(/\s+/)
    .filter(w => w.length > 0 && !/^(?:[aA]n?|[tT]he)$/.test(w)); // exclude "a", "an", "the"
  const firstFive = words.slice(0, 5).join(' ');
  return { line1: firstFive || preview.slice(0, 30), fullPreview };
}
