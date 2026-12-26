import { useState, useEffect, useCallback, forwardRef, useImperativeHandle } from "react";
import { fmtInvokeError } from "../lib/invokeError";
import type { CommandOutcome, TimeLimitSettingsDto } from "../types";
import { useSettingsStore } from "../stores/settings";

/// Every field of the DTO except the read-only `sources` map.
type TimeoutFieldKey = Exclude<keyof TimeLimitSettingsDto, "sources">;

/// Keys MUST match `TimeLimitSettingsDto`'s camelCase names.
const TIMEOUT_FIELDS: [TimeoutFieldKey, string][] = [
  ["bash", "Bash"],
  ["check", "Check"],
  ["test", "Test"],
  ["runCode", "Run code"],
  ["runRecipe", "Run recipe"],
  ["terminal", "Terminal"],
  ["toolCall", "Tool call"],
  ["subagentBudget", "Subagent budget"],
  ["mcp", "MCP request"],
  ["hooks", "Hooks"],
  ["webFetch", "Web fetch"],
  ["tavily", "Tavily"],
  ["searxng", "SearxNG"],
  ["remoteSearch", "Remote search"],
  ["openrouter", "OpenRouter"],
  ["doctor", "Doctor probe"],
  ["gitProbe", "Git probe"],
  ["mcpInit", "MCP init"],
  ["lspInit", "LSP init"],
  ["lspRequestTimeoutSecs", "LSP request timeout"],
  ["approval", "Permission prompt"],
];

/// Turn limits: counts, not seconds. Blank tool-call limit = no cap.
const TURN_FIELDS: [TimeoutFieldKey, string][] = [
  ["maxRoundTripsPerTurn", "Round trips per turn"],
  ["maxToolCallsPerTurn", "Tool calls per turn"],
  ["goalMaxIter", "Goal iterations"],
];
const ALL_FIELDS = [...TIMEOUT_FIELDS, ...TURN_FIELDS];
const isTurnField = (k: string) => TURN_FIELDS.some(([f]) => f === k);

const ROW_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "3px 0",
};

const LABEL_STYLE: React.CSSProperties = {
  fontSize: 11,
  color: "var(--ui-text-secondary)",
  minWidth: 150,
  whiteSpace: "nowrap",
};

const INPUT_STYLE: React.CSSProperties = {
  width: 90,
  background: "var(--chrome-bg-deep)",
  color: "var(--ui-text-primary)",
  border: "1px solid var(--chrome-border)",
  borderRadius: 4,
  padding: "4px 6px",
  fontFamily: "var(--ui-mono)",
  fontSize: 12,
  outline: "none",
};

const SOURCE_STYLE: React.CSSProperties = {
  fontSize: 10,
  color: "var(--ui-text-muted)",
  fontFamily: "var(--ui-mono)",
};

interface Props {
  cwd: string;
  /// Empty/null before the first message — the GUI opens sessions lazily. The
  /// backend persists either way and says which happened.
  sessionId: string | null;
  onOutcome?: (o: CommandOutcome) => void;
}

/// Imperative handle: the modal owns Apply, this component owns draft state; Apply calls `apply()`.
export interface TimeLimitSettingsHandle {
  apply: () => void;
}

const TimeLimitSettings = forwardRef<TimeLimitSettingsHandle, Props>(function TimeLimitSettings(
  { cwd, sessionId, onOutcome },
  ref,
) {
  const timeLimits = useSettingsStore((s) => s.timeLimits);
  const loadTimeLimits = useSettingsStore((s) => s.loadTimeLimits);
  const applyTimeLimits = useSettingsStore((s) => s.applyTimeLimits);
  /// Which layer the prefilled value came from, per field — the prefill is the
  /// *resolved* value, so an untouched field and one set to exactly the default
  /// are otherwise indistinguishable.
  const sources = timeLimits?.sources ?? {};
  /// Current text value per field, seeded from the resolved prefill.
  const [values, setValues] = useState<Record<string, string>>({});
  /// Fields the user actually edited. `apply()` sends ONLY these, so an
  /// untouched Apply can't round-trip resolved prefill values back into config.
  const [touched, setTouched] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!cwd) return;
    loadTimeLimits(cwd);
  }, [cwd, loadTimeLimits]);

  // Seed the draft from the prefill; an already-edited field keeps its draft (`...v` wins).
  useEffect(() => {
    if (!timeLimits) return;
    const seed: Record<string, string> = {};
    for (const [key] of ALL_FIELDS) {
      const v = timeLimits[key];
      if (v != null) seed[key] = v;
    }
    setValues((v) => ({ ...seed, ...v }));
  }, [timeLimits]);

  const onFieldChange = useCallback((key: string, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    setTouched((t) => {
      const next = new Set(t);
      next.add(key);
      return next;
    });
  }, []);

  const apply = useCallback(() => {
    if (!cwd) return;
    // Sparse overlay: only touched fields are sent; non-empty sets an override, blank deletes it.
    const settings: Record<string, string> = {};
    for (const [key, label] of ALL_FIELDS) {
      if (!touched.has(key)) continue;
      const raw = (values[key] ?? "").trim();
      if (raw !== "") {
        const n = Number(raw);
        // `/^\d+$/` rejects hex/exponent forms `Number()` accepts but the host's integer parse doesn't.
        if (!/^\d+$/.test(raw) || (n <= 0 && key !== "approval")) {
          onOutcome?.({
            text: `${label} must be a positive whole number${isTurnField(key) ? "" : " of seconds"} (or blank for the default)`,
            level: "error",
          });
          return;
        }
      }
      settings[key] = raw;
    }
    applyTimeLimits(cwd, sessionId ?? "", settings)
      .then((o) => onOutcome?.(o))
      .catch((e) => {
        onOutcome?.({
          text: `couldn't save time limits: ${fmtInvokeError(e)}`,
          level: "error",
        });
      });
  }, [cwd, sessionId, touched, values, onOutcome, applyTimeLimits]);

  useImperativeHandle(ref, () => ({ apply }), [apply]);

  if (!cwd) {
    return (
      <div style={{ fontSize: 10, color: "var(--ui-text-muted)", padding: "4px 0" }}>
        Open a project to configure per-project time limits.
      </div>
    );
  }

  const renderRow = (key: TimeoutFieldKey, label: string) => (
    <div key={key} style={ROW_STYLE}>
      <label htmlFor={`time-limit-${key}`} style={LABEL_STYLE}>
        {label}
      </label>
      <input
        id={`time-limit-${key}`}
        type="text"
        inputMode="numeric"
        value={values[key] ?? ""}
        onChange={(e) => onFieldChange(key, e.target.value)}
        placeholder="default"
        style={INPUT_STYLE}
      />
      <span style={SOURCE_STYLE}>
        {touched.has(key) ? "(edited)" : sources[key] ? `(${sources[key]})` : ""}
      </span>
    </div>
  );

  if (timeLimits === null) {
    return <div style={{ fontSize: 10, color: "var(--ui-text-muted)" }}>Loading…</div>;
  }

  return (
    <div>
      <div
        style={{
          fontSize: 10,
          color: "var(--ui-text-muted)",
          marginBottom: 8,
        }}
      >
        Seconds per operation; blank deletes an override (global/built-in default applies). The
        parenthesized layer is where the value shown came from. Only fields you change are saved.
        An unanswered permission prompt is refused after its limit; 0 waits forever.
      </div>
      {TIMEOUT_FIELDS.map(([key, label]) => renderRow(key, label))}
      <div style={{ fontSize: 10, color: "var(--ui-text-muted)", margin: "10px 0 4px" }}>
        Turn limits (counts). Round trips: built-in 5000, doubled once while a plan has open
        tasks. Tool calls: blank = no limit, below 10 is raised to 10.
      </div>
      {TURN_FIELDS.map(([key, label]) => renderRow(key, label))}
    </div>
  );
});

export default TimeLimitSettings;
