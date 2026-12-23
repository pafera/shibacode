// "Has the user been through first-run setup" — a per-install webview
// preference, persisted the way the GUI's other per-window preferences are
// (`stores/ui.ts`'s browser width, `stores/sound.ts`'s mute/volume):
// localStorage, not the shared TOML.
//
// Deliberately NOT a core config key. The *condition* that opens the flow is
// core's (`provider_setup_needed` → `config::no_providers_configured`), so the
// GUI and TUI cannot disagree about whether this install is configured. This
// flag only records that the GUI already offered its walkthrough, so a user who
// dismissed it is not shown it again — a fact about this front-end, which is
// exactly what does not belong in the shared config file.

const KEY = "shibacode.onboarding.completed";

/** `true` once the first-run flow has been completed or dismissed. Any
 *  storage failure (private mode, cleared site data) reads as "not yet",
 *  which shows the flow rather than hiding it — the safe direction. */
export function onboardingCompleted(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** Record that the flow finished (or was dismissed). Best-effort. */
export function setOnboardingCompleted(done: boolean): void {
  try {
    if (done) window.localStorage.setItem(KEY, "1");
    else window.localStorage.removeItem(KEY);
  } catch {
    // Nothing to do: the flow re-offering itself is a nuisance, not a fault.
  }
}
