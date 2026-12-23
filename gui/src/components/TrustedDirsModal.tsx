import { useEffect, useState } from "react";
import {
  addApprovedDirectory,
  addApprovedFile,
  addApprovedSubdirectory,
  listApprovedDirectories,
  listApprovedFiles,
  listApprovedSubdirectories,
  removeApprovedDirectory,
  removeApprovedFile,
  removeApprovedSubdirectory,
} from "../bridge/commands";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { FileBrowserPanel } from "./FileBrowserPanel";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { isAbsolutePath, joinPath, parentDir as parentOf } from "../lib/path";

export function TrustedDirsModal({ cwd, onClose }: { cwd: string; onClose: () => void }) {
  const containerRef = useFocusTrap(true);

  const [dirs, setDirs] = useState<string[]>([]);
  const [subdirs, setSubdirs] = useState<string[]>([]);
  const [files, setFiles] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddFor, setShowAddFor] = useState<"dirs" | "subdirs" | "files" | null>(null);
  const [editEntry, setEditEntry] = useState<{ section: "dirs" | "subdirs" | "files"; path: string } | null>(null);

  function fetchDirs() {
    setLoading(true);
    setError(null);
    Promise.all([
      listApprovedDirectories(),
      listApprovedSubdirectories(cwd),
      listApprovedFiles(cwd),
    ])
      .then(([d, s, f]) => {
        setDirs(d);
        setSubdirs(s);
        setFiles(f);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    fetchDirs();
  }, []);

  // Enter isn't bound here: `data-autofocus` focuses the Close button, and the browser activates it on Enter.
  useEscapeClose(true, onClose);

  async function removeDir(dir: string) {
    try {
      await removeApprovedDirectory(dir);
      fetchDirs();
    } catch (e) {
      setError(String(e));
    }
  }

  async function removeSubdir(path: string) {
    try {
      await removeApprovedSubdirectory(cwd, path);
      fetchDirs();
    } catch (e) {
      setError(String(e));
    }
  }

  async function removeFile(path: string) {
    try {
      await removeApprovedFile(cwd, path);
      fetchDirs();
    } catch (e) {
      setError(String(e));
    }
  }

  async function handleAddSelection(paths: string[]) {
    if (!showAddFor) return;
    try {
      for (const p of paths) {
        if (showAddFor === "dirs") {
          await addApprovedDirectory(p);
        } else if (showAddFor === "subdirs") {
          await addApprovedSubdirectory(cwd, p);
        } else {
          await addApprovedFile(cwd, p);
        }
      }
      fetchDirs();
    } catch (e) {
      setError(String(e));
    }
    setShowAddFor(null);
  }

  async function handleEditSelection(paths: string[]) {
    if (!editEntry) return;
    try {
      if (editEntry.section === "dirs") {
        await removeApprovedDirectory(editEntry.path);
      } else if (editEntry.section === "subdirs") {
        await removeApprovedSubdirectory(cwd, editEntry.path);
      } else {
        await removeApprovedFile(cwd, editEntry.path);
      }
      for (const p of paths) {
        if (editEntry.section === "dirs") {
          await addApprovedDirectory(p);
        } else if (editEntry.section === "subdirs") {
          await addApprovedSubdirectory(cwd, p);
        } else {
          await addApprovedFile(cwd, p);
        }
      }
      fetchDirs();
    } catch (e) {
      setError(String(e));
    }
    setEditEntry(null);
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Trusted directories"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.6)",
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          ...dialogPanel("85%", "95%"),
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--ui-control-surface)",
          borderRadius: 6,
          padding: "20px 24px",
          width: "90%",
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-secondary)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ ...dialogBody() }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: "bold", color: "var(--ui-accent-selected)" }}>
            Trusted directories
          </div>
          <DialogButton
            onClick={() => setShowAddFor("dirs")}
            bg="var(--ui-control-surface)"
            style={{ padding: "2px 8px" }}
          >
            + Add
          </DialogButton>
        </div>

        {error && (
          <div style={{ fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8 }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)", marginBottom: 12 }}>
            Loading…
          </div>
        ) : dirs.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)", marginBottom: 12 }}>
            No trusted directories
          </div>
        ) : (
          <div style={{ marginBottom: 12 }}>
            {dirs.map((d) => (
              <div
                key={d}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "6px 8px",
                  borderBottom: "1px solid var(--ui-control-surface)",
                  fontSize: 12,
                }}
              >
                <span
                  onClick={() => setEditEntry({ section: "dirs", path: d })}
                  style={{ wordBreak: "break-all", color: "var(--ui-accent-primary)", cursor: "pointer" }}
                >{d}</span>
                <DialogButton
                  onClick={() => removeDir(d)}
                  title="Remove trust"
                  bg="var(--ui-danger-bg)"
                  style={{ padding: "2px 8px", whiteSpace: "nowrap" }}
                >
                  ❌ Remove
                </DialogButton>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, marginTop: 16 }}>
          <div style={{ fontSize: 13, fontWeight: "bold", color: "var(--ui-accent-selected)" }}>
            Trusted subdirectories
          </div>
          <DialogButton
            onClick={() => setShowAddFor("subdirs")}
            bg="var(--ui-control-surface)"
            style={{ padding: "2px 8px" }}
          >
            + Add
          </DialogButton>
        </div>
        {subdirs.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)", marginBottom: 12 }}>
            No subdirectories trusted
          </div>
        ) : (
          <div style={{ maxHeight: 200, overflowY: "auto", marginBottom: 12 }}>
            {subdirs.map((s) => (
              <div
                key={s}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "6px 8px",
                  borderBottom: "1px solid var(--ui-control-surface)",
                  fontSize: 12,
                }}
              >
                <span
                  onClick={() => setEditEntry({ section: "subdirs", path: s })}
                  style={{ wordBreak: "break-all", color: "var(--ui-accent-primary)", cursor: "pointer" }}
                >{s}</span>
                <DialogButton
                  onClick={() => removeSubdir(s)}
                  title="Remove subdirectory trust"
                  bg="var(--ui-danger-bg)"
                  style={{ padding: "2px 8px", whiteSpace: "nowrap" }}
                >
                  ❌ Remove
                </DialogButton>
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, marginTop: 16 }}>
          <div style={{ fontSize: 13, fontWeight: "bold", color: "var(--ui-accent-selected)" }}>
            Trusted files
          </div>
          <DialogButton
            onClick={() => setShowAddFor("files")}
            bg="var(--ui-control-surface)"
            style={{ padding: "2px 8px" }}
          >
            + Add
          </DialogButton>
        </div>
        {files.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)", marginBottom: 12 }}>
            No trusted files
          </div>
        ) : (
          <div style={{ maxHeight: 200, overflowY: "auto", marginBottom: 12 }}>
            {files.map((f) => (
              <div
                key={f}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "6px 8px",
                  borderBottom: "1px solid var(--ui-control-surface)",
                  fontSize: 12,
                }}
              >
                <span
                  onClick={() => setEditEntry({ section: "files", path: f })}
                  style={{ wordBreak: "break-all", color: "var(--ui-accent-primary)", cursor: "pointer" }}
                >{f}</span>
                <DialogButton
                  onClick={() => removeFile(f)}
                  title="Remove file trust"
                  bg="var(--ui-danger-bg)"
                  style={{ padding: "2px 8px", whiteSpace: "nowrap" }}
                >
                  ❌ Remove
                </DialogButton>
              </div>
            ))}
          </div>
        )}
        </div>

        <div style={{ flexShrink: 0, display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
          <DialogButton
            autoFocus
            onClick={onClose}
            bg="var(--ui-control-surface)"
          >
            Close
          </DialogButton>
        </div>

        {showAddFor && (
          <FileBrowserPanel
            cwd={cwd}
            filter={showAddFor === "files" ? "files" : "directories"}
            onSelect={handleAddSelection}
            onClose={() => setShowAddFor(null)}
          />
        )}

        {editEntry && (() => {
          const fullPath = isAbsolutePath(editEntry.path) ? editEntry.path : joinPath(cwd, editEntry.path);
          const parentDir = parentOf(fullPath) ?? cwd;
          return (
            <FileBrowserPanel
              cwd={parentDir}
              filter={editEntry.section === "files" ? "files" : "directories"}
              initialChecked={[fullPath]}
              onSelect={handleEditSelection}
              onClose={() => setEditEntry(null)}
            />
          );
        })()}
      </div>
    </div>
  );
}
