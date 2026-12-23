import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { isNativeHost } from "../host/webview";
import { hostOS } from "../lib/platform";
import { findRanges, paintMatches, revealRange } from "../lib/findInDom";
import { useUiStore } from "../stores/ui";

interface Props {
  tabId: string;
  query: string;
  onQuery: (q: string) => void;
  scrollRef: RefObject<HTMLDivElement>;
  contentRef: RefObject<HTMLDivElement>;
  /** Stops the transcript re-pinning to the bottom under a match. */
  unpin: () => void;
}

const BUTTON = {
  background: "transparent",
  border: "none",
  color: "var(--ui-text-primary)",
  cursor: "pointer",
  padding: "0 4px",
} as const;

/** Find in transcript, for the native window; a browser has its own. */
export function FindBar({ tabId, query, onQuery, scrollRef, contentRef, unpin }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [shown, setShown] = useState({ n: 0, m: 0 });
  const inputRef = useRef<HTMLInputElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const matches = useRef<Range[]>([]);
  const index = useRef(0);
  const key = useRef({}).current;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const mod = hostOS() === "mac" ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || e.shiftKey || e.altKey || e.code !== "KeyF" || e.defaultPrevented) return;
      if (!isNativeHost() || useUiStore.getState().activeTabId !== tabId) return;
      e.preventDefault();
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
        return;
      }
      returnTo.current = document.activeElement as HTMLElement | null;
      setOpen(true);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [tabId]);

  // Shows match `i` (wrapping) of the current list.
  function show(i: number, scroll: boolean) {
    const n = matches.current.length;
    index.current = n ? (i + n) % n : 0;
    const current = matches.current[index.current];
    paintMatches(key, { all: matches.current, current });
    setShown({ n: n ? index.current + 1 : 0, m: n });
    if (scroll && current && scrollRef.current) {
      unpin();
      revealRange(current, scrollRef.current);
    }
  }

  // After the commit that expanded matching blocks; later changes (streaming) don't scroll.
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!open || !root) return;
    matches.current = findRanges(root, query);
    show(0, true);
    const observer = new MutationObserver(() => {
      matches.current = findRanges(root, query);
      show(Math.min(index.current, Math.max(matches.current.length - 1, 0)), false);
    });
    observer.observe(root, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
    // `show` only reads refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query]);

  useEffect(() => () => paintMatches(key, null), [key]);

  if (!open) return null;

  function close() {
    setOpen(false);
    setText("");
    onQuery("");
    paintMatches(key, null);
    if (returnTo.current?.isConnected) returnTo.current.focus();
  }

  return (
    <div
      role="search"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      style={{
        position: "absolute",
        top: 8,
        right: 16,
        zIndex: 11,
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 8px",
        background: "var(--chrome-bg-surface)",
        border: "1px solid var(--chrome-border)",
        borderRadius: 4,
        fontSize: 12,
        color: "var(--ui-text-muted)",
      }}
    >
      <input
        ref={inputRef}
        autoFocus
        aria-label="find in transcript"
        placeholder="Find"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onQuery(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          show(index.current + (e.shiftKey ? -1 : 1), true);
        }}
        style={{
          background: "var(--chrome-bg-deep)",
          color: "var(--ui-text-primary)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 4,
          padding: "2px 6px",
          fontSize: 12,
        }}
      />
      <span aria-live="polite">{query ? `${shown.n} of ${shown.m}` : ""}</span>
      <button type="button" aria-label="previous match" style={BUTTON} onClick={() => show(index.current - 1, true)}>↑</button>
      <button type="button" aria-label="next match" style={BUTTON} onClick={() => show(index.current + 1, true)}>↓</button>
      <button type="button" aria-label="close find" style={BUTTON} onClick={close}>×</button>
    </div>
  );
}
