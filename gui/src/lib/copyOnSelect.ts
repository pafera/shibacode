import type { Terminal } from "@xterm/xterm";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";

// xterm fires onSelectionChange per changed cell during a drag plus once more
// on mouse-up; debounce collapses that burst into one clipboard write. Adapted
// from shibaterm's terminalIo.ts::installCopyOnSelect.
const COPY_ON_SELECT_DEBOUNCE_MS = 120;

// Writes the finished selection to the native clipboard (no Cmd+C needed).
// `enabled` is read at selection time so a settings toggle needs no remount.
// Returned disposer also cancels a pending debounced write.
export function installCopyOnSelect(
  terminal: Terminal,
  { enabled }: { enabled: () => boolean },
): () => void {
  let debounce: number | undefined;
  const disposable = terminal.onSelectionChange(() => {
    if (!enabled()) return;
    window.clearTimeout(debounce);
    debounce = window.setTimeout(() => {
      const selection = terminal.getSelection();
      if (selection) {
        writeText(selection).catch((err) => console.error("clipboard write failed:", err));
      }
    }, COPY_ON_SELECT_DEBOUNCE_MS);
  });
  return () => {
    disposable.dispose();
    if (debounce !== undefined) window.clearTimeout(debounce);
  };
}

// Editable surfaces are excluded on purpose: selecting composer text to type
// or paste over it must not clobber whatever the user was about to paste.
function inEditable(node: Node | null): boolean {
  let el = node instanceof Element ? node : node?.parentElement ?? null;
  while (el) {
    const tag = el.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || (el as HTMLElement).isContentEditable) return true;
    // xterm owns its own selection (see installCopyOnSelect); under the DOM
    // renderer it would also surface here, and copying twice is the bug.
    if (el.classList.contains("xterm")) return true;
    el = el.parentElement;
  }
  return false;
}

// Copy-on-select for the rest of the UI — transcript, diffs, panels — so the
// behavior matches the terminal panes rather than stopping at their edge.
// Same 120ms trailing debounce: `selectionchange` fires per extension step
// while a drag is in flight.
export function installDocumentCopyOnSelect(
  doc: Document,
  { enabled }: { enabled: () => boolean },
): () => void {
  let debounce: number | undefined;
  let last = "";
  const onChange = () => {
    if (!enabled()) return;
    window.clearTimeout(debounce);
    debounce = window.setTimeout(() => {
      const sel = doc.getSelection();
      if (!sel || sel.isCollapsed) return;
      if (inEditable(sel.anchorNode) || inEditable(sel.focusNode)) return;
      const text = sel.toString();
      if (!text || text === last) return;
      last = text;
      writeText(text).catch((err) => console.error("clipboard write failed:", err));
    }, COPY_ON_SELECT_DEBOUNCE_MS);
  };
  doc.addEventListener("selectionchange", onChange);
  return () => {
    doc.removeEventListener("selectionchange", onChange);
    if (debounce !== undefined) window.clearTimeout(debounce);
  };
}
