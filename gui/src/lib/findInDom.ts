const BLOCKS = "p,li,div,pre,td,th,h1,h2,h3,h4,h5,h6,summary,button,blockquote";

/** Case-insensitive matches under `root`; a match may span inline elements, not blocks. */
export function findRanges(root: Node, query: string): Range[] {
  if (!query) return [];
  const re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const runs: Text[][] = [];
  let block: Element | null = null;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (node.parentElement?.closest("style,[data-find-skip]")) continue;
    const owner: Element | null = node.parentElement?.closest(BLOCKS) ?? null;
    if (owner !== block || runs.length === 0) runs.push([]);
    block = owner;
    runs[runs.length - 1].push(node);
  }
  const out: Range[] = [];
  for (const run of runs) {
    for (const m of run.map((n) => n.data).join("").matchAll(re)) {
      const range = document.createRange();
      let pos = 0;
      let started = false;
      const end = m.index + m[0].length;
      for (const n of run) {
        const next = pos + n.length;
        if (!started && m.index < next) {
          range.setStart(n, m.index - pos);
          started = true;
        }
        if (end <= next) {
          range.setEnd(n, end - pos);
          break;
        }
        pos = next;
      }
      out.push(range);
    }
  }
  return out;
}

type Marks = { all: Range[]; current?: Range };
// Highlight names are document-wide, so every pane's bar paints the union.
const panes = new Map<object, Marks>();

/** Mark this pane's matches; `null` removes them. */
export function paintMatches(key: object, marks: Marks | null): void {
  const prev = panes.get(key)?.current;
  prev?.startContainer.parentElement?.removeAttribute("data-find-current");
  if (marks) panes.set(key, marks);
  else panes.delete(key);
  if (typeof CSS === "undefined" || !CSS.highlights) {
    // Old webviews: outline the current match's element.
    marks?.current?.startContainer.parentElement?.setAttribute("data-find-current", "");
    return;
  }
  const values = [...panes.values()];
  CSS.highlights.set("find-match", new Highlight(...values.flatMap((v) => v.all)));
  const current = new Highlight(...values.flatMap((v) => (v.current ? [v.current] : [])));
  current.priority = 1;
  CSS.highlights.set("find-current", current);
}

/** Scroll each scrollable ancestor up to `scroller` so the match is centred. */
export function revealRange(range: Range, scroller: HTMLElement): void {
  for (let el = range.startContainer.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight) {
      const at = (range.getBoundingClientRect?.() ?? el.getBoundingClientRect()).top;
      el.scrollTop += at - el.getBoundingClientRect().top - el.clientHeight / 2;
    }
    if (el === scroller) break;
  }
}
