import { useEffect, useMemo, useRef, useState } from "react";
import {
  attachSession,
  backgroundWake,
  cancelTurn,
  stopBackgroundAgents,
  closeSession,
  deepseekPeakStatus,
  getProviderSettings,
  getSessionInfo,
  getShibaDesign,
  isTurnActive,
  listGuiCommands,
  loadSession,
  newSession,
  openSession,
  providerSetupNeeded,
  runCommand,
  saveShibaDesign,
  sendMessage,
  startHandsFree,
  stopHandsFree,
} from "../../bridge/commands";
import type { AttachedSession, Tab, ViewMessage, GuiCommand, ReportTable, ProviderSettings, Review, DeepSeekPeakStatus } from "../../types";
import type { RangeView } from "../CostPanel";
import { UserMessage } from "../messages/UserMessage";
import { AssistantMessage } from "../messages/AssistantMessage";
import { ToolCallBlock } from "../messages/ToolCallBlock";
import { ToolResultBlock } from "../messages/ToolResultBlock";
import { DiffBlock } from "../messages/DiffBlock";
import { SubagentBlock, SubagentSummaryLine } from "../messages/SubagentBlock";
import { TurnSummaryLine } from "../messages/TurnSummaryLine";
import { SystemMessage } from "../messages/SystemMessage";
import { playSound } from "../../lib/sound";
import { onboardingCompleted } from "../../lib/onboarding";
import { parseShibaArg, shibaAck, SHIBA_USAGE, type ShibaDesign } from "../../lib/shiba";
import { useAgentStream } from "../../hooks/useAgentStream";
import { usePeerTasks } from "../../hooks/usePeerTasks";
import { useUiStore } from "../../stores/ui";
import { useDomainStore } from "../../stores/domain";
import { useSoundStore } from "../../stores/sound";
import { useAutoScroll } from "../../hooks/useAutoScroll";
import { useSoundPopover } from "../../hooks/useSoundPopover";
import { useVoiceRecording } from "../../hooks/useVoiceRecording";
import { useHover } from "../../hooks/useHover";
import { useSpeakStore } from "../../stores/speak";
import { stripMarkdown } from "../../lib/speak";
import { makeTabTitle } from "../../lib/title";
import { fmtInvokeError } from "../../lib/invokeError";
import { conversationSnapshotLines, pushWrapped, truncate } from "../../lib/overview";
import { tabSnapshotRegistry } from "../../lib/tabSnapshot";
import { tabStatusRegistry, lastOutputLine, type TabStatus } from "../../lib/tabStatus";

/** One prompt waiting in the send queue. */
export interface QueuedPrompt {
  /** Stable identity for the list key and for removal. */
  id: string;
  text: string;
  image?: string;
}

let queuedPromptSeq = 0;

/**
 * Slash commands `handleSend` answers itself, without reaching the backend or
 * starting a turn. They are never queued — they are instant, and making
 * `/sound off` wait behind a ten-minute turn would read as the app ignoring
 * the click.
 */
const FRONTEND_ONLY_COMMANDS = new Set([
  // /shiba is handled entirely frontend-side below (like
  // /sound) — it never reaches the backend, so it must not queue behind a
  // running turn either.
  "/models", "/provider", "/new", "/sound", "/goals", "/extensions", "/welcome", "/shiba",
]);

/**
 * Palette entries this front-end answers itself, appended to what
 * `list_gui_commands` returns.
 *
 * They are GUI surfaces over core state, not slash commands: adding them to
 * `shibacode::slash` would advertise them to the TUI, which has no panel to
 * open. `read_only` is true for all three — none starts a turn, so none is
 * queued behind one (see `mustQueue`).
 */
const GUI_LOCAL_COMMANDS: GuiCommand[] = [
  { name: "/goals", description: "Goal dashboard: stage, branch, worktree, iteration, acceptance gate", read_only: true, gui: true },
  { name: "/extensions", description: "Installed memory notes, packs and skills", read_only: true, gui: true },
  { name: "/welcome", description: "First-run setup: pick a provider, enter a key, choose a model", read_only: true, gui: true },
];

const viewCache = new WeakMap<object, ViewMessage>();
function viewOf(item: object, build: () => ViewMessage): ViewMessage {
  let v = viewCache.get(item);
  if (!v) { v = build(); viewCache.set(item, v); }
  return v;
}
const callCache = new WeakMap<object, { id: string; name: string; arguments: string }>();
function callOf(item: { id: string; name: string; arguments: string }) {
  let c = callCache.get(item);
  if (!c) { c = { id: item.id, name: item.name, arguments: item.arguments }; callCache.set(item, c); }
  return c;
}

export function useConversationState(tab: Tab) {
  const sessionPath = tab.sessionPath;
  const cwd = tab.cwd;
  const [messages, setMessages] = useState<ViewMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Prompts submitted while a turn is running; each runs as its own turn, in
  // order, once the prior one finishes — NOT the TUI's mid-turn steering.
  const [queue, setQueue] = useState<QueuedPrompt[]>([]);
  // True while the persisted transcript is being read off disk for display.
  // The pane renders a loading indicator instead of a blank transcript so
  // content doesn't appear to "pop in" after a pause.
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [cmdOutputs, setCmdOutputs] = useState<{ text: string; level: string; tables?: ReportTable[] }[]>([]);
  const [commands, setCommands] = useState<GuiCommand[]>([]);
  // No voice path: the backend's offer to install the local engine (text), until answered.
  const [voiceOffer, setVoiceOffer] = useState<string | null>(null);

  // Command outcomes are transient banners, not transcript entries; auto-clear
  // after a read window, restarted by each new outcome.
  useEffect(() => {
    if (cmdOutputs.length === 0) return;
    const timer = window.setTimeout(() => setCmdOutputs([]), 5000);
    return () => window.clearTimeout(timer);
  }, [cmdOutputs]);
  const [showProvider, setShowProvider] = useState(false);
  const [providerInitialUrl, setProviderInitialUrl] = useState<string | undefined>(undefined);
  const [showBranches, setShowBranches] = useState(false);
  // The change set `/diff` or `/commit` returned, or null when closed.
  const [review, setReview] = useState<Review | null>(null);
  const [showMcp, setShowMcp] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [showTrustedDirs, setShowTrustedDirs] = useState(false);
  const [showPermissionRules, setShowPermissionRules] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [showTurns, setShowTurns] = useState(false);
  // The CostPanel's open state IS the range it opens on; `null` is closed. A
  // separate boolean would let the toolbar's button reopen the panel on
  // whatever range the last-clicked status-bar pill left behind.
  const [costView, setCostView] = useState<RangeView | null>(null);
  // The mode selector's open state, lifted so the status bar's mode pills raise
  // the same menu the composer's own button does. One state for one menu: two
  // triggers cannot then both think they opened it.
  const [showModeMenu, setShowModeMenu] = useState(false);
  const [showSubagentProvider, setShowSubagentProvider] = useState(false);
  const [showFallbackProvider, setShowFallbackProvider] = useState(false);
  const [showSecondaryFallbackProvider, setShowSecondaryFallbackProvider] = useState(false);
  const [showVisionProxyProvider, setShowVisionProxyProvider] = useState(false);
  const [showCompactProvider, setShowCompactProvider] = useState(false);
  const [showParallel, setShowParallel] = useState(false);
  // The goal dashboard, opened from any of the StatusBar's goal pills.
  const [showGoals, setShowGoals] = useState(false);
  // Installed memory notes / packs / skills.
  const [showExtensions, setShowExtensions] = useState(false);
  const [showLsp, setShowLsp] = useState(false);
  const [showTimeLimit, setShowTimeLimit] = useState(false);
  const [showFileBrowser, setShowFileBrowser] = useState(false);
  const [pendingFilePaths, setPendingFilePaths] = useState<{ paths: string[]; tick: number } | null>(null);
  const [pendingAtInsertPaths, setPendingAtInsertPaths] = useState<string[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  // First-run walkthrough. Opened by the `provider_setup_needed` probe
  // below on a fresh install, and re-openable from the palette with `/welcome`.
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [historyInject, setHistoryInject] = useState<{ text: string; tick: number } | null>(null);

  const [handsFree, setHandsFree] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [statusRefreshTick, setStatusRefreshTick] = useState(0);
  const [provider, setProvider] = useState<ProviderSettings | null>(null);
  // Peak-pricing status of the active provider, for the main-chat banner.
  // Decided in core (`deepseek_peak_status`); this is display only.
  const [peakStatus, setPeakStatus] = useState<DeepSeekPeakStatus | null>(null);
  // Persisted photoreal-shiba coat for this cwd, shared with the TUI's /shiba.
  const [shibaDesign, setShibaDesign] = useState<string>("c");
  const soundEnabled = useSoundStore((s) => s.enabled);
  const volume = useSoundStore((s) => s.volume);
  const setEnabledFromVolume = useSoundStore((s) => s.setEnabledFromVolume);
  const { showSoundPopup, setShowSoundPopup, popupPos, soundPopupRef, soundBtnRef, soundPopupPortalRef, soundHov, soundHovH } = useSoundPopover();
  const speakEnabled = useSpeakStore((s) => s.speakEnabled);
  const setSpeakEnabled = useSpeakStore((s) => s.setSpeakEnabled);
  const speakStoreLoad = useSpeakStore((s) => s.load);
  const [speakHov, speakHovH] = useHover();
  const [mcpHov, mcpHovH] = useHover();
  const [toolsHov, toolsHovH] = useHover();
  const [branchHov, branchHovH] = useHover();
  const [settingsHov, settingsHovH] = useHover();
  const [trustedDirsHov, trustedDirsHovH] = useHover();
  const [permRulesHov, permRulesHovH] = useHover();
  const [lspHov, lspHovH] = useHover();
  const [timeLimitHov, timeLimitHovH] = useHover();
  const [errorsHov, errorsHovH] = useHover();
  const [agentMode, setAgentMode] = useState(false);
  const [turnsHov, turnsHovH] = useHover();
  const [costHov, costHovH] = useHover();
  const [subagentHov, subagentHovH] = useHover();
  const [fallbackHov, fallbackHovH] = useHover();
  const [secondaryFallbackHov, secondaryFallbackHovH] = useHover();
  const [visionProxyHov, visionProxyHovH] = useHover();
  const [compactHov, compactHovH] = useHover();
  const [parallelHov, parallelHovH] = useHover();
  const { scrollRef, contentRef, userScrolledUp, setUserScrolledUp, handleScroll, markGesture, unpin } = useAutoScroll();
  const openingRef = useRef(false);
  const pendingBranchReload = useRef(false);
  // ms of last local send; read by the busy reconcile below so it never fights
  // the optimistic setBusy(true) in handleSend before the backend registers the turn.
  const lastLocalSendRef = useRef(0);
  const [sending, setSending] = useState(0);
  // The last wake offer that was answered: one offer, one answer.
  const seenWakeRef = useRef<object | null>(null);
  const live = useAgentStream(sessionId);
  // The mount-time attach, awaited by openSessionForTab so the two never race.
  const attachingRef = useRef<Promise<string | null> | null>(null);
  // The running session's file; a new chat's tab has no sessionPath.
  const livePathRef = useRef<string | undefined>(undefined);
  // Events were missed mid-turn: re-read the transcript when the turn ends.
  const resyncAtEndRef = useRef(false);

  function resyncTranscript() {
    const path = sessionPath ?? livePathRef.current;
    if (!path) return;
    const sentAt = lastLocalSendRef.current;
    loadSession(path)
      .then((msgs) => {
        // A prompt sent meanwhile is only in the live items: wait for its turn.
        if (lastLocalSendRef.current !== sentAt) { resyncAtEndRef.current = true; return; }
        setMessages(msgs);
        live.clearTranscript();
      })
      .catch((err) => console.error("resync failed:", err));
  }

  function restoreAttached(a: AttachedSession) {
    livePathRef.current = a.path;
    live.restore(a);
    setBusy(a.turn_active);
    if (a.turn_active) resyncAtEndRef.current = true;
  }

  // Live text thumbnail for the tab Overview: reads transcript + in-progress
  // stream through a ref so Overview can re-read on its own tick without this
  // component re-registering per token. Keyed on tab.id, cleaned up on unmount.
  const snapshotRef = useRef<() => string[]>(() => []);
  snapshotRef.current = () => {
    const lines = conversationSnapshotLines(messages, live.streaming);
    for (const item of live.finalized) {
      if (item.kind === "user") {
        pushWrapped(lines, "› ", item.text);
      } else if (item.kind === "message") {
        if (item.text.trim()) pushWrapped(lines, "", item.text);
      } else if (item.kind === "tool_call") {
        lines.push(`⚙ ${item.name}`);
      } else if (item.kind === "tool_result") {
        const first = item.output.split("\n").find((l) => l.trim()) ?? "";
        if (first) lines.push(`  ${truncate(first, 80)}`);
      }
      // Skip file_change, subagent, error, system — they're transient chrome
      // that would crowd the compact thumbnail with noise.
    }
    return lines.slice(-40);
  };
  // Sidebar status line for this tab: the newest model or subagent output,
  // plus plan task counts. Read through a ref for the same reason as the
  // snapshot above — the sidebar polls it on its own tick.
  const statusRef = useRef<() => TabStatus>(() => ({ line: "", done: 0, total: 0 }));
  statusRef.current = () => {
    let text = live.streaming;
    if (!text.trim() && live.turnActive) {
      // Model waiting on a subagent: show what the subagent is emitting.
      for (const id of Object.keys(live.subagentOutputs)) {
        const sub = live.subagentOutputs[Number(id)]?.text ?? "";
        if (sub.trim()) text = sub;
      }
    }
    if (!text.trim()) {
      // Newest model text from the live turn, then the persisted transcript.
      for (let i = live.finalized.length - 1; i >= 0; i--) {
        const item = live.finalized[i];
        if (item.kind === "message" && item.text.trim()) { text = item.text; break; }
      }
    }
    if (!text.trim()) {
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (m.role === "assistant" && m.text.trim()) { text = m.text; break; }
      }
    }
    let done = 0;
    let total = 0;
    for (const plan of live.plans) {
      for (const task of plan.tasks) {
        total++;
        if (task.status === "done") done++;
      }
    }
    return { line: lastOutputLine(text), done, total };
  };

  useEffect(() => {
    const fn = () => snapshotRef.current();
    const statusFn = () => statusRef.current();
    tabSnapshotRegistry.set(tab.id, fn);
    tabStatusRegistry.set(tab.id, statusFn);
    return () => {
      if (tabSnapshotRegistry.get(tab.id) === fn) tabSnapshotRegistry.delete(tab.id);
      if (tabStatusRegistry.get(tab.id) === statusFn) tabStatusRegistry.delete(tab.id);
    };
  }, [tab.id]);

  useEffect(() => {
    // Reset state when tab changes
    setSessionId(null);
    setBusy(false);
    setMessages([]);
    setCmdOutputs([]);
    setShowHistory(false);
    setHistoryInject(null);
    openingRef.current = false;
    attachingRef.current = null;
    livePathRef.current = undefined;
    resyncAtEndRef.current = false;

    if (!sessionPath) return;
    let disposed = false;
    // The agent may outlive the page (reload): rebind to it and to its open prompt.
    attachingRef.current = attachSession(sessionPath, null)
      .then((a) => {
        if (disposed || !a) return null;
        live.bindSession(a.id);
        setSessionId(a.id);
        useUiStore.getState().setTabSessionId(tab.id, a.id);
        restoreAttached(a);
        return a.id;
      })
      .catch((err) => { console.error("attach_session failed:", err); return null; });
    setTranscriptLoading(true);
    loadSession(sessionPath)
      .then((msgs) => { setMessages(msgs); setUserScrolledUp(false); })
      .catch((err) => { console.error("load_session failed:", err);
  setCmdOutputs((p) => [...p, { text: `could not load this session: ${fmtInvokeError(err)}`, level: "error" }]); })
      .finally(() => setTranscriptLoading(false));
    return () => { disposed = true; };
  }, [sessionPath, tab.id]);

  // Auto-title: update "New chat" to first prompt preview after turn completes.
  const autoTitledRef = useRef(false);

  useEffect(() => {
    if (live.turnEndedTick === 0) return;
    if (!sessionId) return;
    if (autoTitledRef.current) return;
    const currentTab = useUiStore.getState().tabs.find((t) => t.id === tab.id);
    if (!currentTab || currentTab.title !== "New chat") return;
    autoTitledRef.current = true;
    getSessionInfo(sessionId)
      .then((info) => {
        if (info.first_user_preview) {
          const { line1, fullPreview } = makeTabTitle(info.first_user_preview);
          useUiStore.getState().setTabTitle(tab.id, line1, fullPreview);
        }
      })
      .catch((err) => console.error("get_session_info failed:", err));
  }, [live.turnEndedTick, sessionId, tab.id]);

  // Clear historyInject after the Composer has consumed it (one render cycle
  // later), so it doesn't permanently shadow the voice injectedText via `??`.
  useEffect(() => {
    if (!historyInject) return;
    const id = setTimeout(() => setHistoryInject(null), 0);
    return () => clearTimeout(id);
  }, [historyInject]);

  useEffect(() => {
    listGuiCommands()
      .then((c) => setCommands([...(Array.isArray(c) ? c : []), ...GUI_LOCAL_COMMANDS]))
      // Even with the backend list unavailable the GUI-local entries work,
      // since `handleSend` answers them without an invoke.
      .catch((err) => { console.error(err); setCommands([...GUI_LOCAL_COMMANDS]); });
  }, []);

  useEffect(() => {
    getShibaDesign(cwd).then(setShibaDesign).catch(console.error);
  }, [cwd]);

  // Load custom sound paths on mount so sounds work without opening settings.
  const loadCustomPaths = useSoundStore((s) => s.loadCustomPaths);
  useEffect(() => {
    if (cwd) loadCustomPaths(cwd);
  }, [cwd, loadCustomPaths]);

  useEffect(() => {
    if (cwd) speakStoreLoad(cwd);
  }, [cwd, speakStoreLoad]);

  // Active provider/model for the status bar. Re-fetched after a provider change
  // (see ProviderPanel's onApplied below) so the bar tracks /provider + /models.
  function refreshProvider() {
    getProviderSettings(cwd)
      .then(setProvider)
      .catch((err) => console.error("get_provider_settings failed:", err));
  }
  useEffect(refreshProvider, [cwd]);

  // Re-checks on provider change and a 1min interval, so a chat left open
  // across a peak/off-peak boundary doesn't keep showing a stale warning.
  useEffect(() => {
    const url = provider?.server_url;
    if (!url) return;
    let cancelled = false;
    const refresh = () => {
      deepseekPeakStatus(url)
        .then((s) => { if (!cancelled) setPeakStatus(s ?? null); })
        .catch(() => { if (!cancelled) setPeakStatus(null); });
    };
    refresh();
    const t = window.setInterval(refresh, 60_000);
    return () => { cancelled = true; window.clearInterval(t); };
  }, [provider?.server_url]);

  // First-run setup: when core (`config::no_providers_configured`) reports
  // nothing has ever been configured, open the provider/key/model panel.
  // Cannot re-fire: picking anything writes state that makes it false, and
  // the ref guards a re-render before that lands.
  const setupChecked = useRef(false);
  useEffect(() => {
    if (setupChecked.current) return;
    setupChecked.current = true;
    providerSetupNeeded()
      .then((needed) => {
        if (!needed) return;
        // A brand-new install gets the walkthrough, which then hands off
        // to the provider panel itself. Once the user has been through it (or
        // dismissed it) the old behaviour stands — straight to the panel — so
        // an install that still has no provider is never left with nothing.
        if (onboardingCompleted()) {
          setProviderInitialUrl(undefined);
          setShowProvider(true);
        } else {
          setShowOnboarding(true);
        }
      })
      .catch((err) => console.error("provider_setup_needed failed:", err));
  }, []);

  // Release session lock when the pane unmounts (tab closed)
  useEffect(() => {
    return () => {
      if (sessionId) {
        closeSession(sessionId).catch(console.error);
      }
    };
  }, [sessionId]);

  // Clear busy on any turn-terminal event
  useEffect(() => {
    if (live.turnEndedTick > 0) setBusy(false);
  }, [live.turnEndedTick]);

  // Must run before the queue drain below, whose send it has to notice. An
  // error exists only in the live items, so it stays up until the next turn.
  useEffect(() => {
    if (live.turnEndedTick === 0 || !resyncAtEndRef.current) return;
    if (live.finalized[live.finalized.length - 1]?.kind === "error") return;
    resyncAtEndRef.current = false;
    resyncTranscript();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.turnEndedTick]);

  useEffect(() => {
    if (!sessionId) return;
    const onReconnected = () => {
      attachSession(null, sessionId)
        .then((a) => {
          if (!a) { setBusy(false); return; }
          restoreAttached(a);
          if (!a.turn_active) resyncTranscript();
        })
        .catch((err) => console.error("attach_session failed:", err));
    };
    window.addEventListener("shibacode:reconnected", onReconnected);
    return () => window.removeEventListener("shibacode:reconnected", onReconnected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Show busy whenever a turn is actually streaming — including turns the
  // backend injects on its own (the `/goal` loop, hands-free), which never pass
  // through `handleSend`. Paired with the `turnEndedTick` clear above.
  useEffect(() => {
    if (live.turnActive) setBusy(true);
  }, [live.turnActive]);

  // Accept the agent's offer to resume on finished background work
  // Only when idle with an empty queue: otherwise the
  // agent re-offers after the next turn, so ignoring costs nothing. The host
  // refuses while a goal owns the session, which is the same rule the TUI's
  // handler applies locally.
  useEffect(() => {
    const what = live.wakeOffer;
    if (!what || what === seenWakeRef.current || busy || queue.length > 0) return;
    if (!sessionId || live.goalActive) return;
    seenWakeRef.current = what;
    setBusy(true);
    backgroundWake(sessionId).then((accepted) => {
      if (!accepted) setBusy(false);
    }).catch((err) => {
      console.error("background_wake failed:", err);
      setBusy(false);
    });
  }, [live.wakeOffer, busy, queue, sessionId, live.goalActive]);

  usePeerTasks(
    sessionId,
    // Not in the pass in which the effect above answers a wake offer.
    !busy && queue.length === 0 && sending === 0 && !live.goalActive &&
      (!live.wakeOffer || live.wakeOffer === seenWakeRef.current),
    live.turnActive,
    live.turnEndedTick,
    live.peerOffer,
    live.peerGone,
    lastLocalSendRef,
    setBusy,
  );

  // Drain one queued prompt per idle transition: the entry is removed before
  // handleSend runs, and handleSend sets busy synchronously before its first
  // await, so both land in the same commit and this effect's next run stops.
  useEffect(() => {
    if (busy || queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    void handleSend(next.text, next.image);
    // `handleSend` is redefined every render; depending on it would re-run this
    // effect constantly. The queue and the idle flag are the real triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, queue]);

  // Reconcile `busy` against the backend's real turn state. Why: the
  // agent-event listener filters on session_id === sidRef.current
  // (useAgentStream.ts); events emitted between open/new_session returning
  // and the ref moving are dropped (turn_done included), leaving `busy` stuck
  // true with nothing to clear it. Runs on session bind and window refocus.
  // Skipped within SEND_RECONCILE_GRACE_MS of a local send so it doesn't
  // fight the optimistic setBusy(true) in handleSend; the bind-time reconcile
  // is deferred until the grace expires instead, still healing a lost turn_done.
  useEffect(() => {
    if (!sessionId) return;
    const SEND_RECONCILE_GRACE_MS = 4000;
    let disposed = false;
    const withinGrace = () => Date.now() - lastLocalSendRef.current < SEND_RECONCILE_GRACE_MS;
    const reconcile = () => {
      if (disposed || withinGrace()) return;
      isTurnActive(sessionId)
        .then((active) => {
          if (disposed || withinGrace()) return;
          setBusy(active);
        })
        .catch((err) => console.error("is_turn_active failed:", err));
    };
    const delay = Math.max(0, SEND_RECONCILE_GRACE_MS - (Date.now() - lastLocalSendRef.current));
    const timer = setTimeout(reconcile, delay);
    window.addEventListener("focus", reconcile);
    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener("focus", reconcile);
    };
  }, [sessionId]);

  // Cancel speech on any turn end; must run BEFORE the speak trigger so it
  // doesn't cancel speech the trigger just started. Web Speech API is
  // optional (absent in jsdom, not guaranteed on every WebKit build) —
  // `?.` guards this hot path; `speak` below is guarded by try/catch instead.
  useEffect(() => {
    if (live.turnEndedTick === 0) return;
    window.speechSynthesis?.cancel();
  }, [live.turnEndedTick]);

  // Uses voiceTurnEndedTick, not turnEndedTick, to avoid a race where terminal
  // events clear lastSubmitWasVoice in the same dispatch that bumps
  // turnEndedTick; voiceTurnEndedTick only bumps for voice-initiated turns.
  const spokenTickRef = useRef(0);
  useEffect(() => {
    const tick = live.voiceTurnEndedTick;
    if (tick === 0 || tick === spokenTickRef.current) { spokenTickRef.current = tick; return; }
    spokenTickRef.current = tick;
    if (!speakEnabled) return;
    const lastMsg = [...live.finalized].reverse().find((m) => m.kind === "message");
    if (!lastMsg || typeof lastMsg.text !== "string") return;
    const stripped = stripMarkdown(lastMsg.text);
    if (stripped.length === 0 || stripped.length > 600) return;
    // Built inside the try: SpeechSynthesisUtterance is part of the same
    // optional API as window.speechSynthesis, so a runtime lacking one lacks both.
    try {
      if (!window.speechSynthesis) return;
      const utterance = new SpeechSynthesisUtterance(stripped);
      window.speechSynthesis.speak(utterance);
    } catch (e) {
      console.warn("speech synthesis failed:", e);
    }
  }, [live.voiceTurnEndedTick, speakEnabled, live.finalized]);

  // A branch switch is not a turn: the live session emits only a System ack and
  // autosaves the new active branch to disk. When that ack lands (it grows
  // live.finalized) and a switch is pending, bump reloadTick to re-read history.
  useEffect(() => {
    if (pendingBranchReload.current) {
      pendingBranchReload.current = false;
      setReloadTick((t) => t + 1);
    }
  }, [live.finalized.length]);

  // Reload transcript off disk after a confirmed branch switch; clear live
  // items too since they belonged to the branch switched away from (batched
  // with setMessages — no flicker). Keyed only on reloadTick.
  useEffect(() => {
    if (reloadTick === 0 || !sessionPath) return;
    setTranscriptLoading(true);
    loadSession(sessionPath)
      .then((msgs) => {
        setMessages(msgs);
        live.clearTranscript();
        setUserScrolledUp(false);
      })
      .catch((err) => { console.error("reload_session failed:", err);
  setCmdOutputs((p) => [...p, { text: `could not load this session: ${fmtInvokeError(err)}`, level: "error" }]); })
      .finally(() => setTranscriptLoading(false));
  }, [reloadTick]);

  // The hands-free loop ended (said "reverse course", stopped, or any backend
  // exit). Flip the indicator off; idempotent with the toggle's own setHandsFree.
  useEffect(() => {
    if (live.handsFreeExitedTick === 0) return;
    setHandsFree(false);
  }, [live.handsFreeExitedTick]);

  // Surface the one-time Vosk model download at its boundaries (not per-chunk
  // progress) as system lines.
  useEffect(() => {
    const d = live.voiceDownload;
    if (!d) return;
    if (d.phase === "started") setCmdOutputs((p) => [...p, { text: "downloading voice model…", level: "info" }]);
    else if (d.phase === "ready") setCmdOutputs((p) => [...p, { text: "voice model ready", level: "success" }]);
    else if (d.phase === "failed") setCmdOutputs((p) => [...p, { text: `voice model download failed: ${d.error ?? ""}`, level: "error" }]);
    else if (d.phase === "unsupported") { setCmdOutputs((p) => [...p, { text: d.error ?? "voice transcription unsupported in this build", level: "info" }]); setHandsFree(false); }
    else if (d.phase === "offer") { setVoiceOffer(d.error ?? "download and set up the local voice engine?"); setHandsFree(false); }
  }, [live.voiceDownload]);

  function acceptVoiceOffer() {
    setVoiceOffer(null);
    void runSlash("/voiceprovider local parakeet yes");
  }

  async function handleHandsFreeToggle() {
    if (handsFree) {
      // Stop: the backend loop also emits HandsFreeExited (handled below).
      if (sessionId) stopHandsFree(sessionId).catch((e) => console.error("stop_hands_free failed:", e));
      setHandsFree(false);
      return;
    }
    // Flip on immediately (matches handleVoiceStart's optimistic setRecording)
    // so a re-click routes to the stop branch instead of a second loop.
    setHandsFree(true);
    try {
      let id = sessionId;
      if (!id) {
        id = await openSessionForTab();
        // An open is already in flight — drop the indicator back rather than
        // starting a loop with no session to feed.
        if (!id) { setHandsFree(false); return; }
      }
      await startHandsFree(id);
    } catch (err) {
      console.error("start_hands_free failed:", err);
      setHandsFree(false);
    }
  }

  // Open this tab's backend agent and bind it into UI state, returning its
  // session id; every path needing a live agent comes through here (sessions
  // open lazily). Returns null when another open is already in flight — the
  // caller must abandon rather than proceed with no session. The in-flight
  // guard releases in `finally`, not left latched: latching it open-ended used
  // to mean one failed open bricked every later call for the tab's lifetime.
  async function openSessionForTab(): Promise<string | null> {
    if (openingRef.current) return null;
    openingRef.current = true;
    let id: string;
    try {
      const attached = await attachingRef.current;
      if (attached) return attached;
      id = sessionPath
        ? await openSession(sessionPath)
        : await newSession(cwd);
    } finally {
      openingRef.current = false;
    }
    live.bindSession(id);
    setSessionId(id);
    useUiStore.getState().setTabSessionId(tab.id, id);
    // Fire-and-forget: refresh sidebar projects so a session in a new cwd
    // shows up; on failure the project just appears on next mount.
    useDomainStore.getState().loadProjects().catch(console.error);
    return id;
  }

  async function runSlash(line: string) {
    let id = sessionId;
    try {
      let outcome = await runCommand(id ?? "", cwd, line);
      // needs_session: the command reached no live agent and delivered
      // nothing, so open one and run the line again (retried at most once).
      // The backend decides this itself (dispatch clears the flag when a live
      // agent exists) rather than us enumerating which commands need an
      // agent; re-running is safe since nothing was delivered — see
      // SlashResult::NotApplied.
      if (outcome.needs_session) {
        const opened = await openSessionForTab();
        if (opened) {
          id = opened;
          outcome = await runCommand(id, cwd, line);
        }
      }
      // Push when there is text OR at least one table, so a tables-only
      // outcome is never dropped.
      if (outcome.text || (outcome.tables && outcome.tables.length > 0)) {
        setCmdOutputs((p) => [...p, { text: outcome.text ?? "", level: outcome.level, tables: outcome.tables }]);
      }
      // The backend names an intent; open the surface this front-end has.
      // An unknown name is reported rather than ignored — silently dropping it
      // is how a command comes to "succeed" while doing nothing.
      if (outcome.open_panel) {
        switch (outcome.open_panel) {
          case "branch": setShowBranches(true); break;
          case "models": setProviderInitialUrl(undefined); setShowProvider(true); break;
          case "theme": useUiStore.getState().openSettings(cwd); break;
          default:
            setCmdOutputs((p) => [...p, {
              text: `this build cannot open the "${outcome.open_panel}" panel`,
              level: "error",
            }]);
        }
      }
      // `/diff` and `/commit` return a change set to review. A `confirm`
      // field means nothing has happened yet — the panel performs it.
      if (outcome.review) {
        setReview(outcome.review);
      }
      // `/context` changes the context length out of band (no turn), so nudge the
      // status bar to re-fetch its snapshot now instead of waiting for next turn.
      if (outcome.level !== "error" && line.trim().startsWith("/context")) {
        setStatusRefreshTick((t) => t + 1);
      }
      // `/agent` toggles the backend's agent_mode flag — sync the local state
      // so the toolbar button and StatusBar pill reflect the new value.
      if (line.trim().startsWith("/agent") && outcome.text) {
        setAgentMode(outcome.text.includes("agent mode on"));
      }
    } catch (err) {
      setCmdOutputs((p) => [...p, { text: fmtInvokeError(err), level: "error" }]);
    }
  }

  /** Whether `text` must wait for the running turn — only work that would start a turn is deferred. */
  function mustQueue(text: string): boolean {
    if (!busy) return false;
    const trimmed = text.trim();
    if (!trimmed.startsWith("/")) return true;
    const bare = trimmed.split(" ")[0];
    if (FRONTEND_ONLY_COMMANDS.has(bare)) return false;
    return !commands.find((c) => c.name.split(" ")[0] === bare)?.read_only;
  }

  /** Append a prompt to the send queue; `drainQueue` dispatches it later. */
  function enqueue(text: string, image?: string) {
    queuedPromptSeq += 1;
    setQueue((q) => [...q, { id: `q${queuedPromptSeq}`, text, image }]);
  }

  function removeQueued(id: string) {
    setQueue((q) => q.filter((p) => p.id !== id));
  }

  function clearQueue() {
    setQueue([]);
  }

  /** `submit`, counted while it runs: a peer task must not overtake a command on its way. */
  async function handleSend(text: string, image?: string) {
    setSending((n) => n + 1);
    try {
      await submit(text, image);
    } finally {
      setSending((n) => n - 1);
    }
  }

  async function submit(text: string, image?: string) {
    // Queue before anything else so a queued prompt is replayed through this
    // same function later, taking every branch below exactly as a fresh submit
    // would. Routing it around them is how a queued `/goal` would silently
    // become a plain message.
    if (mustQueue(text)) {
      enqueue(text, image);
      return;
    }
    const trimmed = text.trim();
    // `/models` and `/provider` open the picker panel rather than running as a
    // backend command. `/provider <url>` pre-seeds the panel with that URL.
    if (trimmed === "/models") {
      setProviderInitialUrl(undefined);
      setShowProvider(true);
      return;
    }
    if (trimmed === "/provider" || trimmed.startsWith("/provider ")) {
      const arg = trimmed.slice("/provider".length).trim();
      setProviderInitialUrl(arg || undefined);
      setShowProvider(true);
      return;
    }

    // `/goal` needs a live session for the forwarder to drive; ensure one,
    // mark busy, then dispatch. A bare `/goal` is a usage error the backend
    // returns without a session, so route it through the plain slash path.
    if (trimmed === "/goal" || trimmed.startsWith("/goal ")) {
      if (trimmed.slice("/goal".length).trim() === "") {
        await runSlash(text);
        return;
      }
      setBusy(true);
      try {
        let id = sessionId;
        if (!id) {
          id = await openSessionForTab();
          // Another open is in flight, so this /goal never starts — release the
          // busy gate we optimistically took, or the composer stays in Cancel
          // with no turn behind it.
          if (!id) { setBusy(false); return; }
        }
        const outcome = await runCommand(id, cwd, text);
        if (outcome.text || (outcome.tables && outcome.tables.length > 0)) {
          setCmdOutputs((p) => [...p, { text: outcome.text ?? "", level: outcome.level, tables: outcome.tables }]);
        }
        // A failed start (e.g. a goal already running) never streams a turn, so
        // release busy; a successful start keeps it true via `turnActive`.
        if (outcome.level === "error") setBusy(false);
      } catch (err) {
        setCmdOutputs((p) => [...p, { text: fmtInvokeError(err), level: "error" }]);
        setBusy(false);
      }
      return;
    }
    // `/shiba [1..4|off]` switches or hides the photoreal head. Handled
    // frontend-side (like /theme): it only changes a visual preference and
    // persists it per-cwd, so it never needs a live session or the backend.
    if (trimmed === "/shiba" || trimmed.startsWith("/shiba ")) {
      const arg = trimmed.slice("/shiba".length).trim();
      if (arg === "") {
        setCmdOutputs((p) => [...p, { text: shibaAck(shibaDesign as ShibaDesign), level: "info" }]);
        return;
      }
      const design = parseShibaArg(arg);
      if (!design) {
        setCmdOutputs((p) => [...p, { text: `/shiba: ${SHIBA_USAGE}, got '${arg}'`, level: "error" }]);
        return;
      }
      setShibaDesign(design);
      try {
        await saveShibaDesign(cwd, design);
      } catch (err) {
        setCmdOutputs((p) => [...p, { text: `saving shiba design failed: ${fmtInvokeError(err)}`, level: "error" }]);
        return;
      }
      setCmdOutputs((p) => [...p, { text: shibaAck(design), level: "success" }]);
      return;
    }
    // `/new` opens a fresh conversation tab in this cwd — the GUI equivalent of
    // the TUI's in-place session reset. Handled frontend-side (like /theme): it
    // reuses the same affordance as the "New chat" button and never touches the
    // current session or the backend run_command dispatch.
    if (trimmed === "/new") {
      useUiStore.getState().openNewConversation(cwd);
      return;
    }
    // `/sound [on|off|volume <0-100>]` controls the GUI's audio cues. Like the
    // TUI's `/sound`, but the GUI's sound lives in the webview (the `sound` store
    // → localStorage), so this is intercepted frontend-side and never reaches the
    // backend run_command — a bare `/sound` reports current state.
    if (trimmed === "/sound" || trimmed.startsWith("/sound ")) {
      const arg = trimmed.slice("/sound".length).trim();
      const snd = useSoundStore.getState();
      if (arg === "") {
        setCmdOutputs((p) => [...p, { text: `sound: ${snd.enabled ? "on" : "off"}, volume: ${snd.volume}`, level: "info" }]);
        return;
      }
      if (arg === "on" || arg === "off") {
        snd.setEnabled(arg === "on");
        setCmdOutputs((p) => [...p, { text: `sound ${arg === "on" ? "enabled" : "disabled"}`, level: "success" }]);
        return;
      }
      const m = arg.match(/^volume\s+(\d{1,3})$/);
      if (m) {
        const v = Math.min(100, parseInt(m[1], 10));
        snd.setVolume(v);
        setCmdOutputs((p) => [...p, { text: `sound volume: ${v}`, level: "success" }]);
        return;
      }
      setCmdOutputs((p) => [...p, { text: "usage: /sound on|off | /sound volume <0-100>", level: "error" }]);
      return;
    }
    // GUI-local panels over core state. Intercepted here for the
    // same reason `/sound` is: there is nothing for the backend to run, only a
    // surface for this front-end to open.
    if (trimmed === "/goals") {
      setShowGoals(true);
      return;
    }
    if (trimmed === "/extensions") {
      setShowExtensions(true);
      return;
    }
    if (trimmed === "/welcome") {
      setShowOnboarding(true);
      return;
    }
    if (trimmed.startsWith("/")) {
      await runSlash(text);
      return;
    }
    playSound("submit");
    lastLocalSendRef.current = Date.now();
    setBusy(true);
    // Clear transient notifications (model switched, branch switched, etc.)
    // so they don't accumulate across conversation turns.
    setCmdOutputs([]);
    try {
      if (!sessionId) {
        const id = await openSessionForTab();
        // An open is already in flight; this message would go nowhere.
        if (!id) { setBusy(false); return; }
        live.echoUser(text, image ? [image] : []);
        await sendMessage(id, text, image ?? null);
      } else {
        live.echoUser(text, image ? [image] : []);
        await sendMessage(sessionId, text, image ?? null);
      }
      setUserScrolledUp(false);
    } catch (err) {
      console.error("send_message failed:", err);
      // The draft is already cleared and echoed — mark it
      // unsent and surface the failure instead of leaving both silent.
      live.markSendFailed();
      setCmdOutputs((p) => [...p, { text: `send failed: ${fmtInvokeError(err)} — recover the text with ↑`, level: "error" }]);
      setBusy(false);
    }
  }

  const { recording, handleVoiceStart, handleVoiceStop, handleVoiceCancel } = useVoiceRecording({
    sessionId, setSessionId, sessionPath, cwd, tab, live, handleSend, openingRef,
  });

  function handleCancel() {
    if (!sessionId) return;
    // Cancelling is also the user's escape hatch from a stuck spinner, so it
    // must always be able to release `busy` itself. Drop the send grace first
    // so a reconcile right after this isn't suppressed.
    lastLocalSendRef.current = 0;
    cancelTurn(sessionId)
      .then((cancelled) => {
        // `false` = nothing was running. The backend emits a synthetic
        // `turn_cancelled` for that case, but that event is session-id filtered
        // and can be lost to the bind race, so clear locally too.
        if (!cancelled) setBusy(false);
      })
      .catch((err) => {
        // A failed invoke produces no event at all — without this the button
        // stays stuck with no recourse.
        console.error("cancel_turn failed:", err);
        setBusy(false);
      });
  }

  // Double Esc: cancel the turn and stop background subagents (a plain
  // cancel leaves them running).
  function handleStopBackground() {
    if (!sessionId) return;
    lastLocalSendRef.current = 0;
    stopBackgroundAgents(sessionId).catch((err) => {
      console.error("stop_background_agents failed:", err);
    });
  }

  // True when a tool result with the given tool_call_id belongs to an
  // edit_file call — its result text is redundant with the diff table
  // already shown in ToolCallBlock, so we skip ToolResultBlock for it.
  function isEditToolResult(messages: ViewMessage[], i: number): boolean {
    const msg = messages[i];
    if (msg.role !== "tool" || !msg.tool_call_id) return false;
    for (let j = i - 1; j >= 0; j--) {
      const prev = messages[j];
      if (prev.role === "assistant") {
        for (const tc of prev.tool_calls) {
          if (tc.id === msg.tool_call_id) return tc.name === "edit_file";
        }
      }
    }
    return false;
  }

  // Memoized so per-bubble markdown isn't re-parsed on every streamed token:
  // during streaming only live.streaming/thinking change, not this memo's deps.
  const finalizedItems = useMemo(
    () =>
      live.finalized.map((item, i) => {
        if (item.kind === "user") {
          const msg: ViewMessage = {
            role: "user",
            text: item.text,
            reasoning: null,
            tool_calls: [],
            tool_call_id: null,
            images: item.images,
          };
          return <UserMessage key={`live-${i}`} msg={msg} unsent={item.unsent} />;
        }
        if (item.kind === "message") {
          const msg = viewOf(item, () => ({
            role: "assistant",
            text: item.text,
            reasoning: item.reasoning,
            tool_calls: [],
            tool_call_id: null,
            images: [],
          }));
          return <AssistantMessage key={`live-${i}`} msg={msg} />;
        }
        if (item.kind === "tool_call") {
          return (
            <ToolCallBlock
              key={`call-${item.id}`}
              call={callOf(item)}
              editLineStarts={live.editStartsByCallId[item.id]}
              progress={live.toolProgress[item.id]}
            />
          );
        }
        if (item.kind === "tool_result") {
          const msg: ViewMessage = {
            role: "tool",
            text: item.ok ? item.output : `Error: ${item.output}`,
            reasoning: null,
            tool_calls: [],
            tool_call_id: item.id,
            images: [],
          };
          if (item.name === "edit_file") return null;
          return <ToolResultBlock key={`result-${item.id}`} msg={msg} />;
        }
        if (item.kind === "file_change") {
          return <DiffBlock key={`live-${i}`} path={item.path} />;
        }
        if (item.kind === "subagent") {
          const output = live.subagentOutputs[item.subagent_id];
          return (
            <SubagentBlock
              key={`subagent-${item.subagent_id}`}
              label={`${item.model} (#${item.subagent_id})`}
              output={output ?? null}
              tps={live.subagentTps[item.subagent_id] ?? null}
              startedAt={item.started_at}
              running={live.subagentRows[item.subagent_id]?.status === "running"}
            />
          );
        }
        if (item.kind === "subagent_summary") {
          return (
            <SubagentSummaryLine
              key={`subagent-summary-${item.subagent_id}`}
              subagentId={item.subagent_id}
              model={item.model}
              elapsedMs={item.elapsed_ms}
              toolCallCount={item.tool_call_count}
              promptTokens={item.prompt_tokens}
              completionTokens={item.completion_tokens}
            />
          );
        }
        if (item.kind === "turn_summary") {
          return <TurnSummaryLine key={`turn-summary-${i}`} text={item.text} />;
        }
        if (item.kind === "system") {
          return <SystemMessage key={`live-${i}`} text={item.text} />;
        }
        if (item.kind === "error") {
          return (
            <div
              key={`live-${i}`}
              style={{
                fontFamily: "var(--ui-mono)",
                fontSize: 12,
                color: "var(--ui-status-error)",
                background: "var(--ui-danger-bg)",
                border: "1px solid var(--ui-status-error)",
                borderRadius: 4,
                padding: "6px 10px",
                // Full provider error bodies (now retained untruncated) can be
                // long and contain unbroken tokens like a raw JSON payload;
                // wrap them inside the bubble instead of overflowing the pane.
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
              }}
            >
              {item.message}
            </div>
          );
        }
        return null;
      }),
    [live.finalized, live.editStartsByCallId, live.toolProgress, live.subagentOutputs, live.subagentTps],
  );

  // In-flight tool calls whose arguments are still streaming
  // (`tool_call_progress`) — the TUI's live preview of tool arguments, which
  // the GUI previously dropped entirely. Replaced by the finalized
  // `tool_call` item (see `finalizedItems`) once the call completes.
  const pendingToolCallItems = useMemo(
    () =>
      Object.entries(live.toolCallProgress).map(([id, call]) => (
        <ToolCallBlock key={`pending-call-${id}`} call={{ id, name: call.name, arguments: call.arguments }} />
      )),
    [live.toolCallProgress],
  );

  return {
    // Exposed so a panel can run a command directly (e.g. review panel's Undo).
    runSlash,
    // Exposed so a control needing a live agent (mode selector, sandbox chip)
    // can create one instead of no-oping on a fresh chat with no session yet.
    openSessionForTab,
    // Extracted from tab
    sessionPath,
    cwd,
    // State
    messages,
    sessionId,
    busy,
    queue,
    removeQueued,
    clearQueue,
    transcriptLoading,
    cmdOutputs,
    setCmdOutputs,
    voiceOffer,
    setVoiceOffer,
    acceptVoiceOffer,
    commands,
    showProvider,
    setShowProvider,
    providerInitialUrl,
    setProviderInitialUrl,
    showBranches,
    setShowBranches,
    review,
    setReview,
    showMcp,
    setShowMcp,
    showTools,
    setShowTools,
    showTrustedDirs,
    setShowTrustedDirs,
    showPermissionRules,
    setShowPermissionRules,
    showErrors,
    setShowErrors,
    showTurns,
    setShowTurns,
    costView,
    setCostView,
    showModeMenu,
    setShowModeMenu,
    showSubagentProvider,
    setShowSubagentProvider,
    showFallbackProvider,
    setShowFallbackProvider,
    showSecondaryFallbackProvider,
    setShowSecondaryFallbackProvider,
    showVisionProxyProvider,
    setShowVisionProxyProvider,
    showCompactProvider,
    setShowCompactProvider,
    showParallel,
    setShowParallel,
    showGoals,
    setShowGoals,
    showExtensions,
    setShowExtensions,
    showOnboarding,
    setShowOnboarding,
    showLsp,
    setShowLsp,
    showTimeLimit,
    setShowTimeLimit,
    showFileBrowser,
    setShowFileBrowser,
    pendingFilePaths,
    setPendingFilePaths,
    pendingAtInsertPaths,
    setPendingAtInsertPaths,
    showHistory,
    setShowHistory,
    historyInject,
    setHistoryInject,
    handsFree,
    reloadTick,
    statusRefreshTick,
    provider,
    peakStatus,
    shibaDesign,
    agentMode,
    setAgentMode,
    // Sound
    soundEnabled,
    volume,
    setEnabledFromVolume,
    showSoundPopup,
    setShowSoundPopup,
    popupPos,
    soundPopupRef,
    soundBtnRef,
    soundPopupPortalRef,
    soundHov,
    soundHovH,
    // Speak
    speakEnabled,
    setSpeakEnabled,
    // Hover states
    speakHov,
    speakHovH,
    mcpHov,
    mcpHovH,
    toolsHov,
    toolsHovH,
    branchHov,
    branchHovH,
    settingsHov,
    settingsHovH,
    trustedDirsHov,
    trustedDirsHovH,
    permRulesHov,
    permRulesHovH,
    lspHov,
    lspHovH,
    timeLimitHov,
    timeLimitHovH,
    errorsHov,
    errorsHovH,
    turnsHov,
    turnsHovH,
    costHov,
    costHovH,
    subagentHov,
    subagentHovH,
    fallbackHov,
    fallbackHovH,
    secondaryFallbackHov,
    secondaryFallbackHovH,
    visionProxyHov,
    visionProxyHovH,
    compactHov,
    compactHovH,
    parallelHov,
    parallelHovH,
    // Scroll
    scrollRef,
    contentRef,
    userScrolledUp,
    setUserScrolledUp,
    handleScroll,
    markGesture,
    unpin,
    // Refs
    openingRef,
    pendingBranchReload,
    // Live stream
    live,
    // Handlers
    handleSend,
    handleCancel,
    handleStopBackground,
    handleHandsFreeToggle,
    handleVoiceStart,
    handleVoiceStop,
    handleVoiceCancel,
    recording,
    // Derived
    finalizedItems,
    pendingToolCallItems,
    isEditToolResult,
    refreshProvider,
  };
}
