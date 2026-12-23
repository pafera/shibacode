import { useEffect, useState } from "react";
import { getProviderSettings, providerSetupNeeded } from "../bridge/commands";
import type { CommandOutcome, ProviderSettings } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { ProviderPanel } from "./ProviderPanel";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { onboardingCompleted, setOnboardingCompleted } from "../lib/onboarding";

/**
 * First-run setup. A fresh install used to open the raw provider picker
 * with no explanation, or — before that probe existed — nothing at all.
 *
 * Three steps, and the middle one is **the existing provider panel**, not a
 * copy of it. Picking a provider, entering a key through
 * `set_api_key` (keyring, or the 0600 config fallback — never plain config
 * written from here) and choosing a model are already that component's job,
 * including the gateway/upstream handling, the DeepSeek peak warning and the
 * "this provider needs a key" logic. Re-implementing a simplified version is
 * how the two would come to disagree about what a configured provider is.
 *
 * Whether the flow opens itself is core's call (`provider_setup_needed` →
 * `config::no_providers_configured`), so the GUI and the TUI cannot disagree
 * about whether this install is set up. The completion flag is local to this
 * front-end (see `lib/onboarding.ts`) because it records only that the GUI
 * already offered its walkthrough.
 */
type Step = "welcome" | "provider" | "done";

export function OnboardingPanel({ sessionId, cwd, onApplied, onClose }: {
  sessionId: string | null;
  cwd: string;
  onApplied: (o: CommandOutcome) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>("welcome");
  const [applied, setApplied] = useState(false);
  const [settings, setSettings] = useState<ProviderSettings | null>(null);
  // Whether core still says nothing is configured. Re-read on the last step so
  // the summary reports the install's real state rather than what this dialog
  // believes it just did.
  const [stillUnconfigured, setStillUnconfigured] = useState<boolean | null>(null);

  // Escape is "not now", which is a completion for flag purposes: a
  // walkthrough that reappears every launch after being dismissed is the
  // failure mode this flag exists to prevent. The provider probe still opens
  // the picker directly on a later launch, so nothing is lost by skipping.
  function finish() {
    setOnboardingCompleted(true);
    onClose();
  }
  useEscapeClose(step !== "provider", finish);
  const containerRef = useFocusTrap(step !== "provider"); // (provider step traps itself)

  useEffect(() => {
    if (step !== "done") return;
    let cancelled = false;
    Promise.all([getProviderSettings(cwd), providerSetupNeeded()])
      .then(([s, needed]) => {
        if (cancelled) return;
        setSettings(s);
        setStillUnconfigured(needed);
      })
      .catch(() => { if (!cancelled) setStillUnconfigured(null); });
    return () => { cancelled = true; };
  }, [step, cwd]);

  // The provider step *is* the provider panel — rendered on its own, since it
  // is a full-screen overlay with its own backdrop and escape handling.
  if (step === "provider") {
    return (
      <ProviderPanel
        sessionId={sessionId}
        cwd={cwd}
        onApplied={(o) => {
          onApplied(o);
          if (o.level !== "error") setApplied(true);
          setStep("done");
        }}
        // Closed without applying: still advance, so the walkthrough ends with
        // an explanation of how to come back rather than vanishing.
        onClose={() => setStep("done")}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseDown={finish}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 25,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Welcome to shibacode"
        style={{
          ...dialogPanel("85%", "92%"),
          width: "min(560px, 92%)",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          padding: 20,
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-primary)",
        }}
      >
        <div style={{ ...dialogBody() }}>
        {step === "welcome" ? (
          <>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 10 }}>
              Welcome to shibacode
            </div>
            <p style={{ fontSize: 12, lineHeight: 1.7, color: "var(--ui-text-secondary)" }}>
              shibacode talks to any OpenAI-compatible endpoint — a local{" "}
              <code>llama-server</code>, DeepSeek, OpenRouter, and others. Nothing
              is configured yet, so the next step is choosing one.
            </p>
            <p style={{ fontSize: 12, lineHeight: 1.7, color: "var(--ui-text-secondary)" }}>
              You will pick a provider, enter its API key if it needs one, and
              choose a model. The key is stored in your system keyring where one
              is available, and in a 0600 config file otherwise — it is never
              written into project settings.
            </p>
            <div style={{ fontSize: 11, color: "var(--ui-text-dim)", margin: "12px 0", lineHeight: 1.7 }}>
              This project: <span style={{ color: "var(--ui-text-secondary)" }}>{cwd}</span>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              <DialogButton onClick={() => setStep("provider")} bg="var(--ui-success-bg)">
                Choose a provider
              </DialogButton>
              <DialogButton onClick={finish} bg="var(--ui-control-surface)">
                Not now
              </DialogButton>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 10 }}>
              {applied && stillUnconfigured === false ? "You're set up" : "Setup not finished"}
            </div>
            {applied && settings ? (
              <p style={{ fontSize: 12, lineHeight: 1.7, color: "var(--ui-text-secondary)" }}>
                Using <span style={{ color: "var(--ui-accent-primary)" }}>{settings.model || "(no model)"}</span>{" "}
                at <span style={{ color: "var(--ui-accent-primary)" }}>{settings.server_url}</span>{" "}
                <span style={{ color: "var(--ui-text-dim)" }}>({settings.source})</span>.
              </p>
            ) : (
              <p style={{ fontSize: 12, lineHeight: 1.7, color: "var(--ui-text-secondary)" }}>
                No provider was applied. You can come back to this walkthrough any
                time with <code>/welcome</code>, or go straight to the picker with{" "}
                <code>/models</code>.
              </p>
            )}
            <div style={{ fontSize: 12, lineHeight: 1.9, color: "var(--ui-text-secondary)", marginTop: 12 }}>
              A few things worth knowing:
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                <li>Type <code>/</code> in the prompt box for the command palette.</li>
                <li><code>/models</code> switches provider or model at any time.</li>
                <li><code>/goal &lt;brief&gt;</code> runs the autonomous plan → implement → review loop; the status bar pills open its dashboard.</li>
                <li><code>/extensions</code> lists the memory notes, packs and skills this install has.</li>
              </ul>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
              <DialogButton onClick={finish} bg="var(--ui-success-bg)">
                {applied ? "Start" : "Close"}
              </DialogButton>
              {!applied && (
                <DialogButton onClick={() => setStep("provider")} bg="var(--ui-control-surface)">
                  Back to the picker
                </DialogButton>
              )}
            </div>
            {onboardingCompleted() && (
              <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginTop: 12 }}>
                This walkthrough will not open by itself again — reopen it with <code>/welcome</code>.
              </div>
            )}
          </>
        )}
        </div>
      </div>
    </div>
  );
}
