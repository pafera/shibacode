import { useEffect, useRef, useState } from "react";
import type { UserPromptEntry } from "../types";
import { useHistoryPrompts } from "../hooks/useHistoryPrompts";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { dialogBody, dialogPanel } from "./dialogChrome";

export function HistorySearchModal({
  cwd,
  onSelect,
  onClose,
}: {
  cwd: string | undefined;
  onSelect: (text: string) => void;
  onClose: () => void;
}) {
  const containerRef = useFocusTrap(true);

  const { allPrompts, fetchPrompts, filterPrompts } = useHistoryPrompts(cwd);
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchPrompts();
  }, [fetchPrompts]);

  const filtered = filterPrompts(query);

  useEffect(() => setSelectedIdx(0), [filtered.length]);

  function handleKeyDown(e: React.KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === "r") {
      e.preventDefault();
      onClose();
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectedIdx((i) => (i + 1) % Math.max(filtered.length, 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIdx((i) => (i - 1 + filtered.length) % Math.max(filtered.length, 1));
        break;
      case "Enter":
        e.preventDefault();
        if (filtered.length > 0 && filtered[selectedIdx]) {
          onSelect(filtered[selectedIdx].text);
          onClose();
        }
        break;
      case "Escape":
        e.preventDefault();
        onClose();
        break;
    }
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="History search"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(0,0,0,0.6)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          ...dialogPanel("85%", "95%"),
          width: "90%",
          background: "var(--chrome-bg-surface, #1e1e1e)",
          border: "1px solid var(--chrome-border, #444)",
          borderRadius: 12,
          boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
        }}
      >
        <div style={{ flexShrink: 0, padding: "12px 16px", borderBottom: "1px solid var(--chrome-border, #444)" }}>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search prompts…"
            style={{
              width: "100%",
              background: "var(--chrome-bg-deep, #111)",
              color: "var(--ui-text-primary, #eee)",
              border: "1px solid var(--chrome-border, #444)",
              borderRadius: 6,
              padding: "10px 14px",
              fontFamily: "var(--ui-mono)",
              fontSize: 14,
              outline: "none",
              boxSizing: "border-box",
            }}
          />
        </div>

        <div style={{ ...dialogBody({ padding: "4px 0" }) }}>
          {filtered.length === 0 && (
            <div style={{ padding: 24, textAlign: "center", color: "var(--ui-text-dim, #888)", fontFamily: "var(--ui-mono)", fontSize: 13 }}>
              {allPrompts.length === 0 ? "No prompts found for this project" : "No matching prompts"}
            </div>
          )}
          {filtered.map((entry, i) => (
            <div
              key={`${entry.session_id}-${entry.text}`}
              onClick={() => { onSelect(entry.text); onClose(); }}
              onMouseEnter={() => setSelectedIdx(i)}
              style={{
                padding: "8px 16px",
                cursor: "pointer",
                background: i === selectedIdx ? "var(--ui-hover-bg, #333)" : "transparent",
                color: "var(--ui-text-primary, #eee)",
                fontFamily: "var(--ui-mono)",
                fontSize: 13,
                borderBottom: "1px solid var(--chrome-border, #333)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {entry.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
