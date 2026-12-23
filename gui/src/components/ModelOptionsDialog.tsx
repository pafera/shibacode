import { useCallback, useEffect, useState } from "react";
import { applyModelOptions, getModelOptions } from "../bridge/commands";
import { fmtInvokeError } from "../lib/invokeError";
import type { CommandOutcome, ModelOptionsDto, ModelOptionsPatch } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";

// The levels the wire accepts, in the order the provider's own scale runs.
// `off` is a level, not the absence of one: clearing the entry is the ↺ reset.
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** "default: medium" — the value and whose it is, which is the whole point. */
function sourced(source: string, value: string): string {
  return `${source}: ${value}`;
}

function fmtMtok(v: number | null): string {
  if (v == null) return "—";
  if (v === 0) return "free";
  return `$${v.toFixed(2)}/M`;
}

/**
 * The per-model settings dialog, opened once a model is picked.
 *
 * Every control shows its `OptionSource` because "medium" is a different
 * statement depending on whether the user chose it for this model or is
 * reading a built-in default they have never seen. Save applies the patch;
 * Esc/Cancel leaves everything unchanged.
 */
export function ModelOptionsDialog({ sessionId, cwd, serverUrl, model, scope, onApplied, onClose }: {
  sessionId: string | null;
  cwd: string;
  serverUrl: string;
  model: string;
  scope: "chat" | "fallback" | "secondary_fallback";
  onApplied: (o: CommandOutcome) => void;
  onClose: () => void;
}) {
  const [opts, setOpts] = useState<ModelOptionsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Only the fields the user touched go in the patch: an absent key means
  // "leave it alone", an explicit null means "clear the override".
  const [patch, setPatch] = useState<ModelOptionsPatch>({});
  const [reasoning, setReasoning] = useState("");
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(0.8);
  const [autocompact, setAutocompact] = useState(0);
  const [showThinking, setShowThinking] = useState<boolean | null>(null);
  const [vision, setVision] = useState<boolean | null>(null);

  useEscapeClose(true, onClose);
  const containerRef = useFocusTrap(true);

  useEffect(() => {
    let cancelled = false;
    getModelOptions(cwd, serverUrl, model)
      .then((o) => {
        if (cancelled) return;
        setOpts(o);
        setReasoning(o.reasoning ?? "");
        setTemperature(o.temperature);
        setTopP(o.top_p);
        setAutocompact(o.autocompact_threshold);
        setShowThinking(o.show_thinking);
        setVision(o.vision_override);
      })
      .catch((e) => !cancelled && setError(fmtInvokeError(e)));
    return () => { cancelled = true; };
  }, [cwd, serverUrl, model]);

  const set = useCallback(<K extends keyof ModelOptionsPatch>(k: K, v: ModelOptionsPatch[K]) => {
    setPatch((p) => ({ ...p, [k]: v }));
  }, []);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const outcome = await applyModelOptions(sessionId ?? "", cwd, serverUrl, model, patch);
      onApplied(outcome);
      onClose();
    } catch (e) {
      setError(fmtInvokeError(e));
    } finally {
      setSaving(false);
    }
  }

  // Fallback scopes edit reasoning only: the sampling knobs and autocompact
  // are project-wide, and a fallback is just another model.
  const showSampling = scope === "chat";
  const showAutocompact = scope === "chat";

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Model options"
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
          ...dialogPanel("85%", "92%"),
          width: "min(560px, 92%)",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 16,
          fontFamily: "var(--ui-mono)",
          fontSize: 12,
          color: "var(--ui-text-primary)",
        }}
      >
        <div style={{ flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Model options</span>
          <span style={{ color: "var(--ui-text-dim)", fontSize: 11 }}>{model}</span>
        </div>

        <div style={{ ...dialogBody({ display: "flex", flexDirection: "column", gap: 10, paddingTop: 10 }) }}>

        {!opts && !error && (
          <div style={{ color: "var(--ui-text-dim)" }}>loading…</div>
        )}

        {opts && (
          <>
            <label style={lbl}>Reasoning effort</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <select
                value={reasoning}
                onChange={(e) => { setReasoning(e.target.value); set("reasoning", e.target.value || null); }}
                style={{ ...input, flex: 1, appearance: "auto" }}
                aria-label="Reasoning effort"
              >
                <option value="">not sent</option>
                {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <DialogButton
                onClick={() => { setReasoning(""); set("reasoning", null); }}
                bg="var(--ui-control-surface)"
                title="Clear this model's override"
                ariaLabel="Reset reasoning"
                style={{ padding: "4px 10px" }}
              >↺</DialogButton>
            </div>
            <div style={hint}>
              {sourced(opts.reasoning_source, opts.reasoning ?? "not sent")}
              {opts.reasoning_sent_as && opts.reasoning_sent_as !== opts.reasoning
                ? ` · sent as ${opts.reasoning_sent_as}`
                : ""}
              {!opts.reasoning_supported && !opts.reasoning
                ? " · no catalog says this model accepts reasoning"
                : ""}
            </div>

            {showSampling && (
              <>
                <label style={lbl}>Temperature</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={temperature}
                    onChange={(e) => { setTemperature(Number(e.target.value)); set("temperature", Number(e.target.value)); }}
                    style={{ flex: 1, accentColor: "var(--ui-accent-primary)" }}
                    aria-label="Temperature"
                  />
                  <span style={{ fontSize: 11, color: "var(--ui-text-secondary)", minWidth: 40, textAlign: "right" }}>
                    {temperature.toFixed(2)}
                  </span>
                  <DialogButton
                    onClick={() => { setTemperature(opts.temperature); set("temperature", null); }}
                    bg="var(--ui-control-surface)"
                    title="Clear this project's override"
                    ariaLabel="Reset temperature"
                    style={{ padding: "4px 10px" }}
                  >↺</DialogButton>
                </div>
                <div style={hint}>{sourced(opts.temperature_source, temperature.toFixed(2))}</div>
              </>
            )}

            {showSampling && (
              <>
                <label style={lbl}>Top-p</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={topP}
                    onChange={(e) => { setTopP(Number(e.target.value)); set("top_p", Number(e.target.value)); }}
                    style={{ flex: 1, accentColor: "var(--ui-accent-primary)" }}
                    aria-label="Top-p"
                  />
                  <span style={{ fontSize: 11, color: "var(--ui-text-secondary)", minWidth: 40, textAlign: "right" }}>
                    {topP.toFixed(2)}
                  </span>
                  <DialogButton
                    onClick={() => { setTopP(opts.top_p); set("top_p", null); }}
                    bg="var(--ui-control-surface)"
                    title="Clear this project's override"
                    ariaLabel="Reset top-p"
                    style={{ padding: "4px 10px" }}
                  >↺</DialogButton>
                </div>
                <div style={hint}>{sourced(opts.top_p_source, topP.toFixed(2))}</div>
              </>
            )}

            {showAutocompact && (
              <>
                <label style={lbl}>Auto-compact at</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    type="range"
                    min={0}
                    max={99}
                    step={1}
                    value={autocompact}
                    onChange={(e) => { setAutocompact(Number(e.target.value)); set("autocompact_threshold", Number(e.target.value)); }}
                    style={{ flex: 1, accentColor: "var(--ui-accent-primary)" }}
                    aria-label="Auto-compact percentage"
                  />
                  <span style={{ fontSize: 11, color: "var(--ui-text-secondary)", minWidth: 30 }}>
                    {autocompact === 0 ? "Off" : `${autocompact}%`}
                  </span>
                  <DialogButton
                    onClick={() => { setAutocompact(opts.autocompact_threshold); set("autocompact_threshold", null); }}
                    bg="var(--ui-control-surface)"
                    title="Clear this project's override"
                    ariaLabel="Reset auto-compact"
                    style={{ padding: "4px 10px" }}
                  >↺</DialogButton>
                </div>
                <div style={hint}>{sourced(opts.autocompact_source, autocompact === 0 ? "off" : `${autocompact}%`)}</div>
              </>
            )}

            {showSampling && (
              <>
                <label style={lbl}>Show thinking</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <select
                    value={showThinking === null ? "" : showThinking ? "on" : "off"}
                    onChange={(e) => {
                      const v = e.target.value === "" ? null : e.target.value === "on";
                      setShowThinking(v);
                      set("show_thinking", v);
                    }}
                    style={{ ...input, flex: 1, appearance: "auto" }}
                    aria-label="Show thinking"
                  >
                    <option value="">project default</option>
                    <option value="on">on</option>
                    <option value="off">off</option>
                  </select>
                  <DialogButton
                    onClick={() => { setShowThinking(null); set("show_thinking", null); }}
                    bg="var(--ui-control-surface)"
                    title="Clear this model's override"
                    ariaLabel="Reset show thinking"
                    style={{ padding: "4px 10px" }}
                  >↺</DialogButton>
                </div>
              </>
            )}

            <div style={{ borderTop: "1px solid var(--chrome-border)", marginTop: 4, paddingTop: 8 }}>
              <label style={lbl}>Accepts images</label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select
                  value={vision === null ? "" : vision ? "on" : "off"}
                  onChange={(e) => {
                    const v = e.target.value === "" ? null : e.target.value === "on";
                    setVision(v);
                    set("vision_override", v);
                  }}
                  style={{ ...input, flex: 1, appearance: "auto" }}
                  aria-label="Accepts images"
                >
                  <option value="">{opts.vision_supported ? "auto (detected: yes)" : "auto (detected: no)"}</option>
                  <option value="on">on</option>
                  <option value="off">off</option>
                </select>
                <DialogButton
                  onClick={() => { setVision(null); set("vision_override", null); }}
                  bg="var(--ui-control-surface)"
                  title="Clear this model's vision override"
                  ariaLabel="Reset accepts images"
                  style={{ padding: "4px 10px" }}
                >↺</DialogButton>
              </div>
              <div style={hint}>
                {opts.vision_override === null
                  ? `detected: ${opts.vision_supported ? "supported" : "not supported"}`
                  : `this model's override: ${opts.vision_override ? "on" : "off"}`}
              </div>
            </div>
            <div style={{ borderTop: "1px solid var(--chrome-border)", marginTop: 4, paddingTop: 8 }}>
              <div style={fact}>context window: {opts.context_length != null ? `${Math.round(opts.context_length / 1000)}k` : "unknown"} ({opts.context_length_source})</div>
              <div style={fact}>input {fmtMtok(opts.input_per_mtok)} · output {fmtMtok(opts.output_per_mtok)}{opts.cache_read_per_mtok != null ? ` · cache read ${fmtMtok(opts.cache_read_per_mtok)}` : ""}</div>
              <div style={fact}>vision: {opts.vision_supported ? "supported" : "not supported"}</div>
              {opts.cache_price_ratio != null && (
                <div style={fact}>cache miss costs {opts.cache_price_ratio}× a hit</div>
              )}
            </div>
          </>
        )}

        {error && (
          <div style={{ fontSize: 11, color: "var(--ui-status-error)", whiteSpace: "pre-wrap" }}>{error}</div>
        )}
        </div>

        <div style={{ flexShrink: 0, display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)">Cancel</DialogButton>
          <DialogButton autoFocus onClick={save} disabled={!opts || saving} bg="var(--ui-accent)">
            Save
          </DialogButton>
        </div>
      </div>
    </div>
  );
}

const lbl: React.CSSProperties = { fontSize: 11, color: "var(--ui-text-secondary)", display: "block" };
const hint: React.CSSProperties = { fontSize: 10, color: "var(--ui-text-muted)" };
const fact: React.CSSProperties = { fontSize: 11, color: "var(--ui-text-dim)" };
const input: React.CSSProperties = {
  background: "var(--chrome-bg-deep)",
  color: "var(--ui-text-primary)",
  border: "1px solid var(--chrome-border)",
  borderRadius: 6,
  padding: "6px 8px",
  fontFamily: "var(--ui-mono)",
  fontSize: 12,
  outline: "none",
};