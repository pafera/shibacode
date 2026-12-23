import { useState, useEffect, useCallback } from "react";
import { getExtraInstructionFiles, saveExtraInstructionFiles } from "../bridge/commands";

const ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "4px 0",
};

const NAME_STYLE: React.CSSProperties = {
  fontSize: 11,
  fontFamily: "var(--ui-mono)",
  color: "var(--ui-text-secondary)",
  minWidth: 140,
};

const HINT_STYLE: React.CSSProperties = {
  fontSize: 10,
  color: "var(--ui-text-muted)",
  marginTop: 4,
  lineHeight: 1.4,
};

const ADD_ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  marginTop: 6,
};

const INPUT_STYLE: React.CSSProperties = {
  flex: 1,
  background: "var(--ui-hover-bg)",
  border: "none",
  borderRadius: 3,
  padding: "3px 6px",
  color: "var(--ui-hover-text-contrast)",
  fontSize: 11,
  outline: "none",
  boxSizing: "border-box",
};

const BTN_STYLE: React.CSSProperties = {
  padding: "3px 8px",
  borderRadius: 3,
  fontSize: 10,
  fontFamily: "inherit",
  cursor: "pointer",
  background: "var(--ui-control-surface)",
  color: "var(--ui-text-secondary)",
  border: "1px solid var(--chrome-border)",
  whiteSpace: "nowrap",
};

const KNOWN_FILES = ["AGENTS.md", "CLAUDE.md"];

interface Props {
  cwd: string;
}

export default function InstructionFilesSettings({ cwd }: Props) {
  const [files, setFiles] = useState<string[] | null>(null);
  const [customName, setCustomName] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!cwd) return;
    getExtraInstructionFiles(cwd).then((list) => {
      setFiles(list);
    });
  }, [cwd]);

  const save = useCallback(
    (next: string[]) => {
      if (!cwd) return;
      setFiles(next);
      setError("");
      saveExtraInstructionFiles(cwd, next).catch((e: string) => {
        setError(e);
        // Revert on failure by reloading from backend.
        getExtraInstructionFiles(cwd).then(setFiles);
      });
    },
    [cwd],
  );

  const toggleKnown = useCallback(
    (name: string, currentlyPresent: boolean) => {
      if (!files) return;
      if (currentlyPresent) {
        save(files.filter((f) => f !== name));
      } else {
        save([...files, name]);
      }
    },
    [files, save],
  );

  const addCustom = useCallback(() => {
    if (!files || !customName.trim()) return;
    const name = customName.trim();
    // Client-side path-separator check (backend re-validates).
    if (name.includes("/") || name.includes("\\")) {
      setError("Filename must not contain path separators (/ or \\).");
      return;
    }
    if (files.includes(name)) {
      setError(`"${name}" is already in the list.`);
      return;
    }
    save([...files, name]);
    setCustomName("");
  }, [files, customName, save]);

  const removeCustom = useCallback(
    (name: string) => {
      if (!files) return;
      save(files.filter((f) => f !== name));
    },
    [files, save],
  );

  if (!cwd) {
    return (
      <div style={{ fontSize: 10, color: "var(--ui-text-muted)", padding: "4px 0" }}>
        Open a project to configure extra instruction files.
      </div>
    );
  }

  if (files === null) {
    return <div style={{ fontSize: 10, color: "var(--ui-text-muted)" }}>Loading…</div>;
  }

  return (
    <div>
      {KNOWN_FILES.map((name) => {
        const present = files.includes(name);
        return (
          <div key={name} style={ROW_STYLE}>
            <input
              type="checkbox"
              checked={present}
              onChange={() => toggleKnown(name, present)}
              style={{ cursor: "pointer", accentColor: "var(--ui-accent-primary)" }}
              aria-label={`${present ? "Remove" : "Add"} ${name}`}
            />
            <span style={NAME_STYLE}>{name}</span>
          </div>
        );
      })}

      {files
        .filter((f) => !KNOWN_FILES.includes(f))
        .map((name) => (
          <div key={name} style={ROW_STYLE}>
            <span style={{ ...NAME_STYLE, color: "var(--ui-accent-primary)" }}>{name}</span>
            <button
              onClick={() => removeCustom(name)}
              style={{
                ...BTN_STYLE,
                color: "var(--ui-error, #e06c75)",
                border: "1px solid var(--ui-error, #e06c75)",
              }}
              aria-label={`Remove ${name}`}
            >
              Remove
            </button>
          </div>
        ))}

      <div style={ADD_ROW_STYLE}>
        <input
          type="text"
          placeholder="e.g. GEMINI.md"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") addCustom();
          }}
          style={INPUT_STYLE}
          aria-label="Custom instruction filename"
        />
        <button onClick={addCustom} style={BTN_STYLE} disabled={!customName.trim()}>
          Add
        </button>
      </div>

      {error && (
        <div style={{ fontSize: 10, color: "var(--ui-error, #e06c75)", marginTop: 4 }}>
          {error}
        </div>
      )}

      <div style={HINT_STYLE}>
        SHIBACODE.md always takes precedence per directory.
        <br />
        Changes apply to newly opened sessions.
      </div>
    </div>
  );
}
