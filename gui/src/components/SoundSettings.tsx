import { useEffect } from "react";
import { saveSoundSettings } from "../bridge/commands";
import { open } from "@tauri-apps/plugin-dialog";
import type { SoundId } from "../lib/sound";
import { useSoundStore } from "../stores/sound";

const SECTION_LABEL: React.CSSProperties = {
  fontSize: 10,
  letterSpacing: "0.1em",
  color: "var(--ui-text-muted)",
  marginBottom: 6,
};

const ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "4px 0",
  fontSize: 11,
};

const NAME_STYLE: React.CSSProperties = {
  fontFamily: "var(--ui-mono)",
  color: "var(--ui-text-secondary)",
  minWidth: 140,
};

const PATH_STYLE: React.CSSProperties = {
  flex: 1,
  fontSize: 10,
  color: "var(--ui-text-muted)",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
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
};

const DISABLED_BTN_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  opacity: 0.4,
  cursor: "not-allowed",
};

const SOUND_LABELS: Record<SoundId, string> = {
  submit: "Submit",
  engage: "Engage",
  start_transmission: "Start Transmission",
  end_transmission: "End Transmission",
  error: "Error",
  input_failed: "Input Failed",
  llm_failed: "LLM Failed",
};

const ALL_SOUND_IDS: SoundId[] = [
  "submit",
  "engage",
  "start_transmission",
  "end_transmission",
  "error",
  "input_failed",
  "llm_failed",
];

interface Props {
  cwd: string;
}

export default function SoundSettings({ cwd }: Props) {
  const customPaths = useSoundStore((s) => s.customPaths);
  const setCustomPath = useSoundStore((s) => s.setCustomPath);
  const loadCustomPaths = useSoundStore((s) => s.loadCustomPaths);

  useEffect(() => {
    if (cwd) {
      loadCustomPaths(cwd);
    }
  }, [cwd, loadCustomPaths]);

  const handleBrowse = async (id: SoundId) => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: "Audio",
            extensions: ["mp3", "wav", "ogg", "flac", "aac", "m4a"],
          },
        ],
      });
      if (selected) {
        const path = selected;
        setCustomPath(id, path);
        // Strip nulls: the host expects a string-to-string map.
        const updated: Record<string, string> = {};
        for (const [k, v] of Object.entries({ ...customPaths, [id]: path })) {
          if (v !== null) updated[k] = v;
        }
        await saveSoundSettings(cwd, updated);
      }
    } catch {
      /* dialog cancelled or failed — no-op */
    }
  };

  const handleReset = async (id: SoundId) => {
    const updated: Record<string, string> = {};
    for (const [k, v] of Object.entries(customPaths)) {
      if (k !== id && v !== null) updated[k] = v;
    }
    setCustomPath(id, null);
    await saveSoundSettings(cwd, updated);
  };

  if (!cwd) {
    return (
      <div style={{ fontSize: 10, color: "var(--ui-text-muted)", padding: "4px 0" }}>
        Open a project to configure per-project sound settings.
      </div>
    );
  }

  return (
    <div>
      {ALL_SOUND_IDS.map((id) => {
        const customPath = customPaths[id];
        return (
          <div key={id} style={ROW_STYLE}>
            <span style={NAME_STYLE}>{SOUND_LABELS[id]}</span>
            <span style={PATH_STYLE}>
              {customPath ? customPath : "Bundled (default)"}
            </span>
            <button
              onClick={() => handleBrowse(id)}
              style={BTN_STYLE}
              aria-label={`Browse custom sound for ${SOUND_LABELS[id]}`}
            >
              Browse…
            </button>
            <button
              onClick={() => handleReset(id)}
              style={customPath ? BTN_STYLE : DISABLED_BTN_STYLE}
              disabled={!customPath}
              aria-label={`Reset ${SOUND_LABELS[id]} to default`}
            >
              Reset
            </button>
          </div>
        );
      })}
    </div>
  );
}
