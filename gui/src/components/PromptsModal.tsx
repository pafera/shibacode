import { useEffect, useRef, useState, useCallback } from "react";
import { deleteGlobalPrompt, listGlobalPrompts, saveGlobalPrompt } from "../bridge/commands";
import type { SavedPrompt } from "../types";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { DialogButton } from "./DialogButton";

interface PromptsModalProps {
  open: boolean;
  onClose: () => void;
  onFill: (text: string) => void;
  onSubmit: (text: string) => void;
}

export function PromptsModal({ open, onClose, onFill, onSubmit }: PromptsModalProps) {
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editText, setEditText] = useState("");
  const [isNew, setIsNew] = useState(false);
  const originalRef = useRef<SavedPrompt | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const overlayRef = useFocusTrap(open);

  const fetchPrompts = useCallback(async () => {
    try {
      const list = await listGlobalPrompts();
      setPrompts(list);
    } catch (err) {
      console.error("list_global_prompts failed:", err);
    }
  }, []);

  useEffect(() => {
    if (open) {
      fetchPrompts();
      setEditingIdx(null);
      setIsNew(false);
    }
  }, [open, fetchPrompts]);

  useEffect(() => {
    if (isNew || editingIdx !== null) {
      setTimeout(() => titleRef.current?.focus(), 50);
    }
  }, [isNew, editingIdx]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isNew || editingIdx !== null) {
          setIsNew(false);
          setEditingIdx(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose, isNew, editingIdx]);

  async function handleSave() {
    const title = editTitle.trim();
    const text = editText.trim();
    if (!title || !text) return;
    try {
      if (editingIdx !== null && originalRef.current) {
        // Re-find by title+text so edits survive a prior delete that shifted indices.
        const fresh = await listGlobalPrompts();
        const origIdx = fresh.findIndex(
          (p) => p.title === originalRef.current!.title && p.text === originalRef.current!.text
        );
        if (origIdx >= 0) {
          await deleteGlobalPrompt(origIdx);
        }
      }
      await saveGlobalPrompt(title, text);
      await fetchPrompts();
      setEditingIdx(null);
      setIsNew(false);
      setEditTitle("");
      setEditText("");
      originalRef.current = null;
    } catch (err) {
      console.error("save_global_prompt failed:", err);
    }
  }

  function handleEdit(index: number, p: SavedPrompt) {
    setEditingIdx(index);
    setIsNew(false);
    setEditTitle(p.title);
    setEditText(p.text);
    originalRef.current = p;
  }

  function handleNew() {
    setEditingIdx(null);
    setIsNew(true);
    setEditTitle("");
    setEditText("");
    originalRef.current = null;
  }

  function handleCancelEdit() {
    setEditingIdx(null);
    setIsNew(false);
    setEditTitle("");
    setEditText("");
    originalRef.current = null;
  }

  async function handleDelete(index: number) {
    try {
      await deleteGlobalPrompt(index);
      await fetchPrompts();
    } catch (err) {
      console.error("delete_global_prompt failed:", err);
    }
  }

  function handleRowClick(p: SavedPrompt) {
    onFill(p.text);
    onClose();
  }

  function handleRowSubmit(p: SavedPrompt) {
    onSubmit(p.text);
    onClose();
  }

  if (!open) return null;

  return (
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label="Prompts"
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
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "12px 16px",
            borderBottom: "1px solid var(--chrome-border, #444)",
          }}
        >
          <span
            style={{
              color: "var(--ui-text-primary, #eee)",
              fontFamily: "var(--ui-mono)",
              fontSize: 14,
              fontWeight: "bold",
            }}
          >
            Prompts
          </span>
          <DialogButton
            onClick={handleNew}
            bg="var(--ui-accent-primary)"
            style={{ padding: "4px 12px" }}
          >
            + New
          </DialogButton>
        </div>

        <div style={{ ...dialogBody({ padding: "4px 0" }) }}>
          {prompts.length === 0 && !isNew && (
            <div
              style={{
                padding: 24,
                textAlign: "center",
                color: "var(--ui-text-dim, #888)",
                fontFamily: "var(--ui-mono)",
                fontSize: 13,
              }}
            >
              No prompts yet. Click "+ New" to create one.
            </div>
          )}

          {(isNew || editingIdx !== null) && (
            <div
              style={{
                padding: "12px 16px",
                borderBottom: "1px solid var(--chrome-border, #333)",
                background: "var(--chrome-bg-deep, #111)",
              }}
            >
              <input
                ref={titleRef}
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Prompt title"
                onKeyDown={(e) => { if (e.key === "Enter") handleSave(); }}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  background: "var(--chrome-bg-surface, #1e1e1e)",
                  color: "var(--ui-text-primary, #eee)",
                  border: "1px solid var(--chrome-border, #444)",
                  borderRadius: 4,
                  padding: "6px 10px",
                  fontFamily: "var(--ui-mono)",
                  fontSize: 12,
                  outline: "none",
                  marginBottom: 6,
                }}
              />
              <textarea
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                placeholder="Prompt text"
                rows={3}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  background: "var(--chrome-bg-surface, #1e1e1e)",
                  color: "var(--ui-text-primary, #eee)",
                  border: "1px solid var(--chrome-border, #444)",
                  borderRadius: 4,
                  padding: "6px 10px",
                  fontFamily: "var(--ui-mono)",
                  fontSize: 12,
                  resize: "vertical",
                  outline: "none",
                  marginBottom: 6,
                }}
              />
              <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                <DialogButton
                  onClick={handleCancelEdit}
                  bg="var(--ui-control-surface)"
                  style={{ padding: "3px 10px" }}
                >
                  Cancel
                </DialogButton>
                <DialogButton
                  onClick={handleSave}
                  bg="var(--ui-accent-primary)"
                  style={{ padding: "3px 10px", fontWeight: 600 }}
                >
                  Save
                </DialogButton>
              </div>
            </div>
          )}

          {prompts.map((p, i) => (
            <div
              key={`${p.title}-${i}`}
              style={{
                padding: "8px 16px",
                borderBottom: "1px solid var(--chrome-border, #333)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                }}
              >
                <div
                  onClick={() => handleRowClick(p)}
                  style={{ flex: 1, cursor: "pointer", minWidth: 0 }}
                >
                  <div
                    style={{
                      color: "var(--ui-text-primary, #eee)",
                      fontFamily: "var(--ui-mono)",
                      fontSize: 13,
                      fontWeight: "bold",
                      marginBottom: 2,
                    }}
                  >
                    {p.title}
                  </div>
                  <div
                    style={{
                      color: "var(--ui-text-dim, #888)",
                      fontFamily: "var(--ui-mono)",
                      fontSize: 11,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {p.text}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 4, flexShrink: 0, alignItems: "center" }}>
                  <DialogButton
                    onClick={() => handleRowSubmit(p)}
                    title="Submit"
                    bg="var(--ui-accent-primary)"
                    style={{ padding: "3px 8px", fontWeight: 600 }}
                  >
                    Submit
                  </DialogButton>
                  <DialogButton
                    onClick={() => handleEdit(i, p)}
                    title="Edit"
                    bg="var(--ui-control-surface)"
                    style={{ padding: "3px 8px" }}
                  >
                    Edit
                  </DialogButton>
                  <DialogButton
                    onClick={() => handleDelete(i)}
                    title="Delete"
                    bg="var(--ui-danger-bg)"
                    style={{ padding: "3px 8px" }}
                  >
                    Delete
                  </DialogButton>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
