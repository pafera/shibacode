import { useEffect, useState } from "react";
import {
  clearAllLspOverrides,
  clearLspOverride,
  getLspLanguage,
  listLspLanguages,
  setLspOverride,
} from "../bridge/commands";
import type { LspLanguageDto } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";

export function LspPanel({ onClose }: { onClose: () => void }) {
  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);
  const [languages, setLanguages] = useState<LspLanguageDto[]>([]);
  const [selected, setSelected] = useState<LspLanguageDto | null>(null);
  const [setBin, setSetBin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function refresh() {
    setLoading(true);
    setError(null);
    try {
      const list = await listLspLanguages();
      setLanguages(list);
      if (selected) {
        const updated = list.find((l) => l.id === selected.id) ?? null;
        setSelected(updated);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    listLspLanguages()
      .then((list) => {
        if (!cancelled) setLanguages(list);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  async function selectLanguage(langId: string) {
    setLoading(true);
    setError(null);
    try {
      const dto = await getLspLanguage(langId);
      setSelected(dto);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  async function handleSetOverride() {
    if (!selected || !setBin.trim()) return;
    setError(null);
    try {
      await setLspOverride(selected.id, setBin.trim());
      setSetBin("");
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleClearOverride() {
    if (!selected) return;
    setError(null);
    try {
      await clearLspOverride(selected.id);
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleClearAll() {
    setError(null);
    try {
      await clearAllLspOverrides();
      await refresh();
    } catch (e) {
      setError(String(e));
    }
  }

  const hasOverrides = languages.some((l) => l.current_override != null);

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="LSP languages"
      onMouseDown={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 20,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          ...dialogPanel("85%", "95%"),
          width: "95%",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-primary)",
        }}
      >
        <div style={{ flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>LSP configuration</span>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)" style={{ padding: "4px 10px", fontWeight: 600 }}>✕</DialogButton>
        </div>

        {error && (
          <div style={{ flexShrink: 0, fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8, whiteSpace: "pre-wrap" }}>{error}</div>
        )}

        {loading && <div style={{ padding: 10, color: "var(--ui-text-dim)", fontSize: 12 }}>loading…</div>}

        {!loading && selected == null && (
          <>
            <div style={{ ...dialogBody({ border: "1px solid var(--chrome-border)", borderRadius: 6 }) }}>
              <div
                style={{
                  position: "sticky",
                  top: 0,
                  zIndex: 1,
                  display: "grid",
                  gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr) 80px",
                  background: "var(--chrome-bg-deep)",
                  borderBottom: "1px solid var(--chrome-border)",
                  fontSize: 11,
                  fontWeight: 600,
                }}
              >
                <span style={{ padding: "6px 10px", color: "var(--ui-text-primary)" }}>Language</span>
                <span style={{ padding: "6px 10px", color: "var(--ui-text-primary)" }}>Binary</span>
                <span style={{ padding: "6px 10px", color: "var(--ui-text-primary)", textAlign: "right" }}>Status</span>
              </div>
              {languages.map((lang) => (
                <div
                  key={lang.id}
                  onClick={() => selectLanguage(lang.id)}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr) 80px",
                    alignItems: "baseline",
                    cursor: "pointer",
                    fontSize: 12,
                    borderBottom: "1px solid var(--chrome-border)",
                  }}
                >
                  <span style={{ padding: "6px 10px", color: "var(--ui-accent-primary)", textAlign: "left" }}>{lang.id}</span>
                  <span style={{ padding: "6px 10px", color: "var(--ui-text-dim)", textAlign: "left", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {lang.active_binary}
                    {lang.current_override != null && (
                      <span style={{ color: "var(--ui-status-favorite)", marginLeft: 2 }}>○</span>
                    )}
                  </span>
                  <span style={{ padding: "6px 10px", textAlign: "right", color: lang.is_installed ? "var(--ui-status-success)" : "var(--ui-status-error)" }}>
                    {lang.is_installed ? "✓ ready" : "✗ missing"}
                  </span>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: 6, marginTop: 10, flexShrink: 0 }}>
              <DialogButton
                onClick={handleClearAll}
                disabled={!hasOverrides}
                bg="var(--ui-control-surface)"
              >
                Clear all overrides
              </DialogButton>
            </div>
          </>
        )}

        {!loading && selected != null && (
          <>
            <div style={{ ...dialogBody() }}>
            <div style={{ marginBottom: 12, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: "var(--ui-accent-primary)" }}>{selected.id}</div>
              <div style={{ fontSize: 11, color: "var(--ui-text-dim)" }}>
                language_id: {selected.language_id}
              </div>
              <div style={{ fontSize: 11, color: "var(--ui-text-dim)" }}>
                default binary: {selected.default_binary}
              </div>
              <div style={{ fontSize: 11, color: "var(--ui-text-dim)" }}>
                current override: {selected.current_override ?? "(none)"}
              </div>
            </div>

            <label style={lbl}>All binaries</label>
            <div style={{ border: "1px solid var(--chrome-border)", borderRadius: 6, marginBottom: 10, fontSize: 12 }}>
              {selected.all_binaries.map((bin) => {
                const isActive = bin === selected.active_binary;
                // No per-binary is_installed; non-active binaries show "?".
                const status = isActive
                  ? selected.is_installed ? "✓" : "✗"
                  : "?";
                const statusColor = isActive
                  ? selected.is_installed ? "var(--ui-status-success)" : "var(--ui-status-error)"
                  : "var(--ui-text-dim)";
                return (
                  <div
                    key={bin}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "4px 10px",
                      borderBottom: "1px solid var(--chrome-border)",
                      background: isActive ? "var(--chrome-border)" : "transparent",
                    }}
                  >
                    <span style={{ color: statusColor, width: 16, textAlign: "center" }}>{status}</span>
                    <span style={{ color: "var(--ui-text-primary)" }}>{bin}</span>
                    {isActive && <span style={{ color: "var(--ui-status-favorite)", marginLeft: "auto" }}>*</span>}
                  </div>
                );
              })}
            </div>

            <label style={lbl}>Set override</label>
            <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
              <input
                value={setBin}
                onChange={(e) => setSetBin(e.target.value)}
                style={input}
                placeholder="binary name…"
              />
              <DialogButton
                onClick={handleSetOverride}
                disabled={!setBin.trim()}
                bg="var(--ui-accent-primary)"
              >
                Set
              </DialogButton>
            </div>

            {selected.current_override != null && (
              <div style={{ marginBottom: 8 }}>
                <DialogButton onClick={handleClearOverride} bg="var(--ui-control-surface)">
                  Clear override
                </DialogButton>
              </div>
            )}
            </div>

            <DialogButton
              onClick={() => { setSelected(null); setError(null); }}
              bg="var(--ui-control-surface)"
              style={{ alignSelf: "flex-start", marginTop: 8, flexShrink: 0 }}
            >
              ← Back
            </DialogButton>
          </>
        )}
      </div>
    </div>
  );
}

const lbl: React.CSSProperties = { fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 4, display: "block" };
const input: React.CSSProperties = {
  flex: 1,
  background: "var(--chrome-bg-deep)",
  color: "var(--ui-text-primary)",
  border: "1px solid var(--chrome-border)",
  borderRadius: 6,
  padding: "6px 8px",
  fontFamily: "var(--ui-mono)",
  fontSize: 12,
  outline: "none",
};
