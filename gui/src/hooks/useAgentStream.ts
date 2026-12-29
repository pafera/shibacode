import { useCallback, useEffect, useReducer, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { attachSession, getTurnHistory, recordTurnComplete, sandboxState } from "../bridge/commands";
import type { ApprovalMeta, AttachedSession, WireEvent, SubagentOutputAccum, SubagentTokenSample, TurnInfo, SandboxPermissions } from "../types";
import { DEFAULT_SANDBOX_PERMISSIONS } from "../types";
import { decideSound, playSound, type TurnPhase } from "../lib/sound";
import { formatTurnSummary } from "../lib/statusFormat";
import { sandboxBackendText } from "../lib/platform";
import {
  newSubagentRow, pushSample, stopRunning, tailLines, taskFromSpawnArgs, truncateAction,
  TAIL_LINES, type SubagentRow,
} from "../lib/subagentPanel";
import { useSettingsStore } from "../stores/settings";

export type LiveItem =
  // `unsent` marks an echoed message whose send_message rejected.
  | { kind: "user"; text: string; images: string[]; unsent?: boolean }
  | { kind: "message"; text: string; reasoning: string | null }
  | { kind: "tool_call"; id: string; name: string; arguments: string }
  | { kind: "tool_result"; id: string; name: string; ok: boolean; output: string }
  | { kind: "file_change"; path: string }
  | { kind: "subagent"; subagent_id: number; model: string; started_at: number }
  /** A finished subagent: the block collapses to this one-line summary. */
  | {
      kind: "subagent_summary";
      subagent_id: number;
      model: string;
      elapsed_ms: number;
      tool_call_count: number;
      prompt_tokens: number;
      completion_tokens: number;
    }
  /** The receipt a finished turn leaves: pre-formatted by `formatTurnSummary`. */
  | { kind: "turn_summary"; text: string }
  | { kind: "error"; message: string }
  | { kind: "system"; text: string };

export interface PlanTaskEntry {
  task_id: string;
  description: string;
  status: string;
  note: string | null;
}

export interface PlanState {
  plan_id: string;
  tasks: PlanTaskEntry[];
}

export interface LiveState {
  streaming: string;
  thinking: string;
  finalized: LiveItem[];
  // Receipt built on `turn_complete`, appended on `turn_done`. Held across the
  // two because the reply is still streaming at `turn_complete` — appending it
  // there puts the footer above the answer it prices. Cleared by a turn that
  // ends abnormally, which never produces one.
  pendingTurnSummary: string | null;
  pendingApproval: { request_id?: string; tool_name: string; arguments: string; reason: string; cacheable: boolean; directory_cacheable: boolean; file_cacheable: boolean; parent_dir_cacheable: boolean; binary_candidate: string | null; glob_candidate: string | null; subagent_id: number | null; meta: ApprovalMeta } | null;
  turnEndedTick: number;
  // Bumped by `background_work_ready` — the agent offering to resume a turn on
  // finished background work. The conversation state accepts the offer when
  // idle; `wakeOffer` says what finished, for the notice it prints.
  wakeOffer: { jobs: number; subagents: number; reports: number } | null;
  // A task of another session that may run: `usePeerTasks` starts it when idle. A new object per offer.
  peerOffer: { task: number } | null;
  // A started task that turned out to be gone, so no turn follows. A new object each time.
  peerGone: { task: number } | null;
  // Bumped by terminal events, only for turns a voice submission started, so
  // the speak trigger fires exactly once per voice turn (avoids a race with
  // lastSubmitWasVoice clearing in the same dispatch). Not bumped by compact_done.
  voiceTurnEndedTick: number;
  // Live MCP connection status (server name -> connected). Independent of the
  // transcript: NOT cleared by clearTranscript.
  mcpStatus: Record<string, boolean>;
  // Voice (push-to-talk) live state. voiceResult is the terminal
  // transcription, edge-triggered via voiceResultTick (submit vs. insert).
  voiceInterim: string | null;
  voiceLevel: number;
  voiceDownload: { phase: string; downloaded?: number; total?: number; error?: string } | null;
  voiceResult: { text: string; submit: boolean } | null;
  voiceResultTick: number;
  // Hands-free (wake-word) loop exit, edge-triggered like voiceResultTick, so
  // the consumer flips its listening indicator off exactly once.
  handsFreeExitedTick: number;
  // True while a turn is streaming, derived from the event stream (set on
  // first token/tool, cleared on terminal event) so the UI tracks busy for
  // turns injected by /goal or hands-free, which skip the frontend send path.
  turnActive: boolean;
  lastSubmitWasVoice: boolean;
  // Token usage from `usage` events. lastUsage drives the CTX bar + IN/OUT
  // pill; session* fields accumulate across the session (one usage event =
  // one request). Survive __clear_transcript__ (branch switch), reset only on
  // __reset__. estimated marks a backend-inferred value so it's never shown
  // as a measurement.
  lastUsage: { prompt: number; completion: number; total: number; estimated: boolean } | null;
  sessionPromptTokens: number;
  // Subset of sessionPromptTokens served from the provider's prefix cache,
  // for pricing cache hits at DeepSeek's rate (up to 120x below miss rate).
  sessionCachedPromptTokens: number;
  sessionCompletionTokens: number;
  sessionTotalTokens: number;
  sessionRequestCount: number;
  goalActive: boolean;
  goalPaused: boolean;
  /** Per-subagent accumulated output text, keyed by subagent_id */
  subagentOutputs: Record<number, SubagentOutputAccum>;
  /** Per-subagent token-sample windows for 5-second trailing TPS computation */
  subagentTokenWindows: Record<number, { firstOutputTime: number; samples: SubagentTokenSample[] }>;
  /** Pre-computed TPS (tokens/sec) per subagent, updated on each subagent_token event */
  subagentTps: Record<number, number>;
  /** Subagents panel rows, keyed by subagent_id. Finished rows linger until the next batch. */
  subagentRows: Record<number, SubagentRow>;
  /** Each subagent's own transcript, keyed by subagent_id, for the click-through view. */
  subagentItems: Record<number, SubagentItem[]>;
  /** spawn_subagent prompts awaiting their subagent_started (FIFO = id order). */
  pendingSpawnPrompts: string[];
  /** Active plan task lists, from plan_update events */
  plans: PlanState[];
  // Plan mode (read-only planning). Driven by plan_mode_changed — agent-side
  // truth — so a tool-driven exit updates the indicator without a toggle.
  planMode: boolean;
  // The last value the agent confirmed; planMode may be an optimistic paint.
  planConfirmed: boolean;
  autoApproveMode: boolean;
  // Agent mode (every gate auto-approved). Null until the first
  // agent_mode_changed event corrects the session snapshot's initial guess.
  agentMode: boolean | null;
  // Sandbox mode (shell writes confined to project tree). Orthogonal to
  // plan/auto-approve/agent — composes with all of them.
  sandboxMode: boolean;
  // Whether the host can actually enforce sandboxMode (sandbox-exec/bwrap
  // present). Rendered instead of sandboxMode wherever an indicator claims a boundary.
  sandboxEffective: boolean;
  // Host capability, independent of the flag; seeded by sandbox_state and
  // refined by every sandbox_mode_changed that arrives with the mode on.
  sandboxAvailable: boolean;
  // Which capabilities the confined shell keeps. Changes independently of the
  // flag, so it rides its own field and is repainted from the same event.
  sandboxPermissions: SandboxPermissions;
  editStartsByCallId: Record<string, number[]>; // per edit_file call, keyed by call ID
  turnHistory: TurnInfo[];
  // Live output lines from in-flight tool calls, keyed by call ID. Preserved
  // through tool_result so output stays visible alongside the result block.
  toolProgress: Record<string, string>;
  // Newline count of each toolProgress entry, so the 5000-line cap is checked
  // without rescanning the text on every streamed line.
  toolProgressLines: Record<string, number>;
  // Streaming tool-call arguments, keyed by call ID, before the
  // full `tool_call` event arrives. Mirrors the TUI's live argument preview
  // (push_tool_call_preview), which the GUI previously had no case for at
  // all — `tool_call_progress` fell through to the unhandled-kind warning.
  toolCallProgress: Record<string, { name: string; arguments: string }>;
}

export function emptyLive(): LiveState {
  return {
    streaming: "",
    thinking: "",
    finalized: [],
    pendingTurnSummary: null,
    pendingApproval: null,
    turnEndedTick: 0,
    wakeOffer: null,
    peerOffer: null,
    peerGone: null,
    voiceTurnEndedTick: 0,
    mcpStatus: {},
    voiceInterim: null,
    voiceLevel: 0,
    voiceDownload: null,
    voiceResult: null,
    voiceResultTick: 0,
    handsFreeExitedTick: 0,
    turnActive: false,
    lastSubmitWasVoice: false,
    lastUsage: null,
    sessionPromptTokens: 0,
    sessionCachedPromptTokens: 0,
    sessionCompletionTokens: 0,
    sessionTotalTokens: 0,
    sessionRequestCount: 0,
    goalActive: false,
    goalPaused: false,
    subagentOutputs: {},
    subagentTokenWindows: {},
    subagentTps: {},
    subagentRows: {},
    subagentItems: {},
    pendingSpawnPrompts: [],
    plans: [],
    planMode: false,
    planConfirmed: false,
    autoApproveMode: false,
    agentMode: null,
    sandboxMode: false,
    sandboxEffective: false,
    sandboxAvailable: false,
    sandboxPermissions: DEFAULT_SANDBOX_PERMISSIONS,
    editStartsByCallId: {},
    turnHistory: [],
    toolProgress: {},
    toolProgressLines: {},
    toolCallProgress: {},
  };
}

// Mirrors the TUI's live tool-output stream cap.
const TOOL_PROGRESS_MAX_LINES = 5000;
const TOOL_PROGRESS_TRIM_SLACK = 500;

function countNewlines(text: string): number {
  let n = 0;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) n++;
  return n;
}

function dropLeadingLines(text: string, n: number): string {
  let i = -1;
  for (let k = 0; k < n; k++) {
    i = text.indexOf("\n", i + 1);
    if (i < 0) return "";
  }
  return text.slice(i + 1);
}

// Parse JSON args and re-serialise so string values are raw (no JSON quoting/escaping).
function formatArgsPlain(argsJson: string): string {
  try {
    const obj = JSON.parse(argsJson);
    if (typeof obj === "object" && obj !== null && !Array.isArray(obj)) {
      const parts: string[] = [];
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === "string") {
          parts.push(`${k}=${v}`);
        } else {
          parts.push(`${k}=${JSON.stringify(v)}`);
        }
      }
      return parts.join(", ");
    }
    return argsJson;
  } catch {
    return argsJson;
  }
}

export type InternalAction =
  | WireEvent
  | { kind: "__reset__" }
  | { kind: "__clear_approval__"; requestId?: string }
  | { kind: "__clear_transcript__" }
  | { kind: "__echo_user__"; text: string; images: string[] }
  | { kind: "__mark_send_failed__" }
  | { kind: "__set_turn_history__"; turnHistory: TurnInfo[] }
  | { kind: "__goal_status__"; goalActive: boolean; goalPaused: boolean }
  | { kind: "__restore_modes__"; plan: boolean; autoApprove: boolean; agent: boolean }
  | { kind: "__set_plan_mode__"; enabled: boolean }
  | { kind: "__set_auto_approve_mode__"; enabled: boolean }
  | { kind: "__set_sandbox_mode__"; enabled: boolean; available: boolean; permissions?: SandboxPermissions }
  | { kind: "__set_sandbox_permissions__"; permissions: SandboxPermissions };

/** One subagent's own transcript, in arrival order (for the click-through view). */
export type SubagentItem =
  | { kind: "message"; text: string; reasoning: string | null }
  | { kind: "tool_call"; name: string; arguments: string }
  | { kind: "tool_result"; name: string; ok: boolean; output: string }
  | { kind: "error"; message: string };

/** Append a streamed chunk to a subagent transcript: prose joins the trailing
 *  message item, thinking joins its `reasoning` (as the main transcript folds
 *  them), and any other item in between starts a fresh message. */
function appendSubagentChunk(items: SubagentItem[], field: "text" | "reasoning", chunk: string): SubagentItem[] {
  const last = items[items.length - 1];
  if (last && last.kind === "message") {
    const next: SubagentItem = field === "text"
      ? { kind: "message", text: last.text + chunk, reasoning: last.reasoning }
      : { kind: "message", text: last.text, reasoning: (last.reasoning ?? "") + chunk };
    return [...items.slice(0, -1), next];
  }
  const fresh: SubagentItem = field === "text"
    ? { kind: "message", text: chunk, reasoning: null }
    : { kind: "message", text: "", reasoning: chunk };
  return [...items, fresh];
}

// Wire kinds already warned about, so a chatty unhandled event warns once
// instead of flooding the console. Deliberately never cleared.
const warnedUnhandledKinds = new Set<string>();

// Patch one panel row; activity revives a row a turn end marked stopped (background subagents).
function patchRow(s: LiveState, id: number, f: (r: SubagentRow) => SubagentRow): Record<number, SubagentRow> {
  const r = s.subagentRows[id];
  if (!r) return s.subagentRows;
  const live = r.status === "stopped" ? { ...r, status: "running" as const, elapsedMs: null } : r;
  return { ...s.subagentRows, [id]: f(live) };
}

export function liveReducer(s: LiveState, ev: WireEvent): LiveState {
  switch (ev.kind) {
    case "token":
      return { ...s, streaming: s.streaming + ev.text, turnActive: true };

    case "thinking":
      if (!useSettingsStore.getState().showThinking) return s;
      return { ...s, thinking: s.thinking + ev.text, turnActive: true };

    case "tool_call_progress": {
      const prev = s.toolCallProgress[ev.id];
      const arguments_ = ((prev?.arguments ?? "") + ev.arguments_delta).slice(-16384);
      return {
        ...s,
        toolCallProgress: { ...s.toolCallProgress, [ev.id]: { name: ev.name, arguments: arguments_ } },
        turnActive: true,
      };
    }

    case "tool_call": {
      const flushed: LiveItem[] = s.streaming || s.thinking
        ? [...s.finalized, { kind: "message", text: s.streaming, reasoning: s.thinking || null }, { kind: "tool_call", id: ev.id, name: ev.name, arguments: ev.arguments }]
        : [...s.finalized, { kind: "tool_call", id: ev.id, name: ev.name, arguments: ev.arguments }];
      // The full call replaces its own preview, if any.
      const { [ev.id]: _done, ...restPreview } = s.toolCallProgress;
      // Queued for the panel row the matching subagent_started creates; ids are
      // assigned in spawn order, so the queue is popped FIFO.
      const spawnTask = ev.name === "spawn_subagent" ? taskFromSpawnArgs(ev.arguments) : null;
      return { ...s, streaming: "", thinking: "", finalized: flushed, toolCallProgress: restPreview, turnActive: true,
        pendingSpawnPrompts: spawnTask !== null ? [...s.pendingSpawnPrompts, spawnTask] : s.pendingSpawnPrompts };
    }

    case "tool_result": {
      const { [ev.id]: _, ...restProgress } = s.toolProgress; // drop live progress, result is in
      const { [ev.id]: _lines, ...restProgressLines } = s.toolProgressLines;
      return { ...s, finalized: [...s.finalized, { kind: "tool_result", id: ev.id, name: ev.name, ok: ev.ok, output: ev.output }], toolProgress: restProgress, toolProgressLines: restProgressLines };
    }

    case "file_change": {
      const next: LiveState = { ...s, finalized: [...s.finalized, { kind: "file_change", path: ev.path }], turnActive: true };
      if (ev.edit_starts && ev.edit_starts.length > 0) {
        for (let i = s.finalized.length - 1; i >= 0; i--) {
          const item = s.finalized[i];
          if (item.kind === "tool_call" && item.name === "edit_file") {
            next.editStartsByCallId = { ...next.editStartsByCallId, [item.id]: ev.edit_starts };
            break;
          }
        }
      }
      return next;
    }

    case "subagent_started": {
      const now = Date.now();
      // Idempotent: a duplicate start must not pop a second prompt.
      const exists = s.subagentRows[ev.subagent_id] !== undefined;
      const anyRunning = Object.values(s.subagentRows).some((r) => r.status === "running");
      // New batch: drop the previous batch's finished rows.
      const kept = anyRunning ? s.subagentRows : {};
      const keptItems: Record<number, SubagentItem[]> = {};
      for (const [k, items] of Object.entries(s.subagentItems)) {
        if (kept[Number(k)]) keptItems[Number(k)] = items;
      }
      // FIFO pop. Known limitation, the same as the TUI: run_goal and
      // delegate_edit also emit subagent_started without a spawn_subagent call,
      // so one of them starting while a prompt is queued takes that prompt.
      const [task = "", ...restPrompts] = s.pendingSpawnPrompts;
      return {
        ...s,
        finalized: [
          ...s.finalized,
          // Stamped here, not in the block, so the elapsed clock survives a remount.
          { kind: "subagent", subagent_id: ev.subagent_id, model: ev.model, started_at: now },
        ],
        subagentOutputs: {
          ...s.subagentOutputs,
          [ev.subagent_id]: { text: "", thinking: "", tokenCount: null },
        },
        subagentRows: exists ? s.subagentRows : { ...kept, [ev.subagent_id]: newSubagentRow(ev.subagent_id, ev.model, task, now) },
        subagentItems: exists ? s.subagentItems : { ...keptItems, [ev.subagent_id]: [] },
        pendingSpawnPrompts: exists ? s.pendingSpawnPrompts : restPrompts,
      };
    }

    case "tool_approval_requested":
      return { ...s, pendingApproval: { request_id: ev.request_id, tool_name: ev.tool_name, arguments: ev.arguments, reason: ev.reason, cacheable: ev.cacheable, directory_cacheable: ev.directory_cacheable, file_cacheable: ev.file_cacheable, parent_dir_cacheable: ev.parent_dir_cacheable, binary_candidate: ev.binary_candidate, glob_candidate: ev.glob_candidate, subagent_id: ev.subagent_id, meta: ev.meta }, turnActive: true };

    // Nobody answered in time: the host refused it, so its modal closes.
    case "tool_approval_expired":
      return s.pendingApproval?.request_id === ev.request_id ? { ...s, pendingApproval: null } : s;

    case "background_work_ready":
      // An offer, not a turn: the resume effect in `useConversationState`
      // accepts it when this tab is idle, and the agent re-offers later if it
      // is not. Nothing in the transcript changes here.
      return { ...s, wakeOffer: { jobs: ev.jobs, subagents: ev.subagents, reports: ev.reports } };

    case "peer_task_ready":
      return { ...s, peerOffer: { task: ev.task } };

    case "peer_task_gone":
      return { ...s, peerGone: { task: ev.task } };

    case "turn_done": {
      const withMessage = s.streaming || s.thinking
        ? [...s.finalized, { kind: "message" as const, text: s.streaming, reasoning: s.thinking || null }]
        : s.finalized;
      // Footer last, so it sits under the reply it prices.
      const finalized: LiveItem[] = s.pendingTurnSummary
        ? [...withMessage, { kind: "turn_summary" as const, text: s.pendingTurnSummary }]
        : withMessage;
      return {
        ...s, streaming: "", thinking: "", finalized, pendingTurnSummary: null,
        turnEndedTick: s.turnEndedTick + 1,
        turnActive: false, lastSubmitWasVoice: false,
        voiceTurnEndedTick: s.lastSubmitWasVoice ? s.voiceTurnEndedTick + 1 : s.voiceTurnEndedTick,
      };
    }

    case "error":
    case "turn_panicked":
      return {
        ...s, streaming: "", thinking: "", pendingTurnSummary: null,
        pendingApproval: null, toolCallProgress: {},
        finalized: [...s.finalized, { kind: "error", message: ev.message }],
        // No subagent_done is coming: a dropped foreground subagent would
        // otherwise pin the panel open forever.
        subagentRows: stopRunning(s.subagentRows, Date.now()),
        turnEndedTick: s.turnEndedTick + 1,
        turnActive: false, lastSubmitWasVoice: false,
        voiceTurnEndedTick: s.lastSubmitWasVoice ? s.voiceTurnEndedTick + 1 : s.voiceTurnEndedTick,
      };

    case "turn_cancelled": {
      const kept = s.streaming || s.thinking
        ? [...s.finalized, { kind: "message", text: s.streaming, reasoning: s.thinking || null } as LiveItem]
        : s.finalized;
      return {
        ...s, streaming: "", thinking: "", pendingTurnSummary: null,
        pendingApproval: null, toolCallProgress: {},
        finalized: [...kept, { kind: "system", text: ev.message } as LiveItem],
        // Background subagents survive the cancel and revive on their next event.
        subagentRows: stopRunning(s.subagentRows, Date.now()),
        turnEndedTick: s.turnEndedTick + 1,
        turnActive: false, lastSubmitWasVoice: false,
        voiceTurnEndedTick: s.lastSubmitWasVoice ? s.voiceTurnEndedTick + 1 : s.voiceTurnEndedTick,
      };
    }

    case "api_key_required":
      return {
        ...s,
        finalized: [...s.finalized, { kind: "error", message: "API key required for " + ev.server_url }],
        turnEndedTick: s.turnEndedTick + 1,
        turnActive: false, lastSubmitWasVoice: false,
        voiceTurnEndedTick: s.lastSubmitWasVoice ? s.voiceTurnEndedTick + 1 : s.voiceTurnEndedTick,
      };

    case "round_reissued":
      return {
        ...s, streaming: "", thinking: "", toolCallProgress: {},
        finalized: [...s.finalized, { kind: "system", text: `${ev.cause} — re-issuing the round trip (attempt ${ev.attempt}/${ev.max})` }],
      };

    case "system":
      return { ...s, finalized: [...s.finalized, { kind: "system", text: ev.text }] };

    case "notice":
      // Lifecycle notices explaining why a turn stopped producing output
      // (undo/redo, loop detection, context exhaustion); surfaced as `system`.
      return { ...s, finalized: [...s.finalized, { kind: "system", text: ev.text }] };

    case "compact_started": {
      // Compaction streams an internal summary as `token` events but is NOT a
      // user turn: flush any real in-flight text first so it doesn't glue to
      // the summary, then mark turnActive for the busy spinner.
      const flushed: LiveItem[] = s.streaming || s.thinking
        ? [...s.finalized, { kind: "message", text: s.streaming, reasoning: s.thinking || null }, { kind: "system", text: ev.text }]
        : [...s.finalized, { kind: "system", text: ev.text }];
      return { ...s, streaming: "", thinking: "", finalized: flushed, turnActive: true };
    }

    case "compact_done": {
      // Discard the streamed summary: it is internal, not a reply.
      const done = { ...s, streaming: "", thinking: "", finalized: [...s.finalized, { kind: "system" as const, text: ev.text }] };
      // A manual /compact never emits turn_done, so it ends here; a turn around it goes on.
      return ev.in_turn ? done : { ...done, turnEndedTick: s.turnEndedTick + 1, turnActive: false };
    }

    case "user_echo": {
      // A prompt injected via hands-free or /goal, bypassing the frontend's
      // send/echo path. Flush any still-streaming text first so it commits
      // ahead of this new user bubble.
      const flushed: LiveItem[] = s.streaming
        ? [...s.finalized, { kind: "message", text: s.streaming, reasoning: s.thinking || null }, { kind: "user", text: ev.text, images: [] }]
        : [...s.finalized, { kind: "user", text: ev.text, images: [] }];
      return { ...s, streaming: "", thinking: "", finalized: flushed };
    }

    case "mcp_status":
      // Replace (not merge): each snapshot is authoritative for every configured server.
      return { ...s, mcpStatus: Object.fromEntries(ev.servers.map((m) => [m.name, m.connected])) };

    case "voice_interim":
      return { ...s, voiceInterim: ev.text };

    case "voice_level":
      return { ...s, voiceLevel: ev.level };

    case "voice_model_download":
      return { ...s, voiceDownload: { phase: ev.phase, downloaded: ev.downloaded, total: ev.total, error: ev.error } };

    case "voice_transcribed": // terminal: clear caption/meter, edge-trigger an insert
      return { ...s, voiceInterim: null, voiceLevel: 0, voiceResult: { text: ev.text, submit: false }, voiceResultTick: s.voiceResultTick + 1 };

    case "voice_submitted": // terminal: clear caption/meter, edge-trigger a submit
      return { ...s, voiceInterim: null, voiceLevel: 0, lastSubmitWasVoice: true, voiceResult: { text: ev.text, submit: true }, voiceResultTick: s.voiceResultTick + 1 };

    case "hands_free_exited":
      return { ...s, voiceInterim: null, voiceLevel: 0, handsFreeExitedTick: s.handsFreeExitedTick + 1 };

    case "usage": // one usage event == one completed request
      return {
        ...s,
        lastUsage: {
          prompt: ev.prompt_tokens,
          completion: ev.completion_tokens,
          total: ev.total_tokens,
          estimated: ev.estimated,
        },
        sessionPromptTokens: s.sessionPromptTokens + ev.prompt_tokens,
        sessionCachedPromptTokens:
          s.sessionCachedPromptTokens + Math.min(ev.cached_prompt_tokens ?? 0, ev.prompt_tokens),
        sessionCompletionTokens: s.sessionCompletionTokens + ev.completion_tokens,
        sessionTotalTokens: s.sessionTotalTokens + ev.total_tokens,
        sessionRequestCount: s.sessionRequestCount + 1,
      };

    case "subagent_token": {
      const existing = s.subagentOutputs[ev.subagent_id] ?? { text: "", thinking: "", tokenCount: null };
      const now = Date.now();
      const prevWindow = s.subagentTokenWindows[ev.subagent_id];
      const firstOutputTime = prevWindow ? prevWindow.firstOutputTime : now;
      const newSamples = [
        ...(prevWindow?.samples ?? []),
        { time: now, count: ev.token_estimate },
      ].filter(s => now - s.time <= 5000);
      // TPS over the surviving samples' span (firstSampleTime), not the sticky
      // firstOutputTime — after a pause, dividing by a full 5s would under-report.
      const sum = newSamples.reduce((acc, s) => acc + s.count, 0);
      const firstSampleTime = newSamples[0]?.time ?? now;
      const elapsedSecs = Math.max(1000, (now - firstSampleTime)) / 1000;
      const elapsedCap = Math.min(elapsedSecs, 5);
      const tps = elapsedCap > 0 ? Math.floor(sum / elapsedCap) : 0;
      return {
        ...s,
        subagentOutputs: {
          ...s.subagentOutputs,
          [ev.subagent_id]: { ...existing, text: existing.text + ev.text },
        },
        subagentTokenWindows: {
          ...s.subagentTokenWindows,
          [ev.subagent_id]: { firstOutputTime, samples: newSamples },
        },
        subagentTps: {
          ...s.subagentTps,
          [ev.subagent_id]: tps,
        },
        subagentRows: patchRow(s, ev.subagent_id, (r) => ({ ...r, action: "writing…", outSamples: pushSample(r.outSamples, ev.token_estimate, now) })),
        subagentItems: {
          ...s.subagentItems,
          [ev.subagent_id]: appendSubagentChunk(s.subagentItems[ev.subagent_id] ?? [], "text", ev.text),
        },
      };
    }

    case "subagent_thinking": {
      const existing = s.subagentOutputs[ev.subagent_id] ?? { text: "", thinking: "", tokenCount: null };
      // The wire carries reasoning text with no token count; ceil(chars/4) is
      // the same estimate the TUI makes for this event.
      const now = Date.now();
      const est = Math.ceil(ev.text.length / 4);
      return {
        ...s,
        subagentOutputs: {
          ...s.subagentOutputs,
          [ev.subagent_id]: { ...existing, thinking: existing.thinking + ev.text },
        },
        subagentRows: patchRow(s, ev.subagent_id, (r) => ({ ...r, action: "thinking…", reasoningTokens: r.reasoningTokens + est, rsnSamples: pushSample(r.rsnSamples, est, now) })),
        subagentItems: {
          ...s.subagentItems,
          [ev.subagent_id]: appendSubagentChunk(s.subagentItems[ev.subagent_id] ?? [], "reasoning", ev.text),
        },
      };
    }

    case "subagent_token_count": {
      const existing = s.subagentOutputs[ev.subagent_id] ?? { text: "", thinking: "", tokenCount: null };
      return {
        ...s,
        subagentOutputs: {
          ...s.subagentOutputs,
          [ev.subagent_id]: { ...existing, tokenCount: { prompt: ev.prompt, completion: ev.completion } },
        },
        // Cumulative, not a delta: set, never add.
        subagentRows: patchRow(s, ev.subagent_id, (r) => ({ ...r, promptTokens: ev.prompt, completionTokens: ev.completion, costMillicents: ev.cost_millicents ?? null })),
      };
    }

    case "subagent_tool_call": {
      const existing = s.subagentOutputs[ev.subagent_id] ?? { text: "", thinking: "", tokenCount: null };
      const line = `\n⎿ ${ev.name}(${formatArgsPlain(ev.arguments)})`;
      return {
        ...s,
        subagentOutputs: {
          ...s.subagentOutputs,
          [ev.subagent_id]: { ...existing, text: existing.text + line },
        },
        subagentRows: patchRow(s, ev.subagent_id, (r) => ({ ...r, toolCalls: r.toolCalls + 1, action: truncateAction(`${ev.name}(${formatArgsPlain(ev.arguments)})`) })),
        subagentItems: {
          ...s.subagentItems,
          [ev.subagent_id]: [...(s.subagentItems[ev.subagent_id] ?? []), { kind: "tool_call" as const, name: ev.name, arguments: ev.arguments }],
        },
      };
    }

    case "subagent_tool_result": {
      const existing = s.subagentOutputs[ev.subagent_id] ?? { text: "", thinking: "", tokenCount: null };
      const firstLine = ev.output.split("\n")[0] ?? "";
      const summary = firstLine.length > 120
        ? firstLine.slice(0, 120) + "…"
        : firstLine;
      const line = `\n  (${ev.ok ? "ok" : "error"}) ${summary}`;
      return {
        ...s,
        subagentOutputs: {
          ...s.subagentOutputs,
          [ev.subagent_id]: { ...existing, text: existing.text + line },
        },
        subagentRows: ev.ok ? s.subagentRows : patchRow(s, ev.subagent_id, (r) => ({ ...r, action: `${ev.name} failed` })),
        subagentItems: {
          ...s.subagentItems,
          [ev.subagent_id]: [...(s.subagentItems[ev.subagent_id] ?? []), { kind: "tool_result" as const, name: ev.name, ok: ev.ok, output: ev.output }],
        },
      };
    }

    case "subagent_error": {
      const existing = s.subagentOutputs[ev.subagent_id] ?? { text: "", thinking: "", tokenCount: null };
      return {
        ...s,
        subagentOutputs: {
          ...s.subagentOutputs,
          [ev.subagent_id]: { ...existing, text: existing.text + `\n  error: ${ev.message}` },
        },
        subagentRows: patchRow(s, ev.subagent_id, (r) => ({ ...r, action: truncateAction(`error: ${ev.message}`) })),
        subagentItems: {
          ...s.subagentItems,
          [ev.subagent_id]: [...(s.subagentItems[ev.subagent_id] ?? []), { kind: "error" as const, message: ev.message }],
        },
      };
    }

    case "plan_update": {
      const { plan_id, task_id, status, note, description } = ev;
      const existingPlan = s.plans.find(p => p.plan_id === plan_id);
      if (!existingPlan) {
        const newPlan: PlanState = {
          plan_id,
          tasks: [{ task_id, description: description ?? "", status, note }],
        };
        return { ...s, plans: [...s.plans, newPlan] };
      }
      const existingTask = existingPlan.tasks.find(t => t.task_id === task_id);
      const updatedTasks = existingTask
        ? existingPlan.tasks.map(t =>
            t.task_id === task_id
              ? { ...t, status, note, description: description ?? t.description }
              : t
          )
        : [...existingPlan.tasks, { task_id, description: description ?? "", status, note }];
      const updatedPlans = s.plans.map(p =>
        p.plan_id === plan_id ? { ...p, tasks: updatedTasks } : p
      );
      return { ...s, plans: updatedPlans };
    }

    case "plan_mode_changed":
      // Mirror the TUI: the mode-change event is also the visible log line,
      // so the toggle path and the tool-driven exit render identically.
      // A setter that changed nothing is confirmed too, and is not news.
      if (ev.enabled === s.planConfirmed) return { ...s, planMode: ev.enabled };
      return {
        ...s,
        planMode: ev.enabled,
        planConfirmed: ev.enabled,
        finalized: [...s.finalized, {
          kind: "system",
          text: ev.enabled
            ? "plan mode on — read-only: the agent may read/search but not edit files or run mutating commands until you approve its plan"
            : "plan mode off — full tool access restored",
        }],
      };

    case "auto_approve_mode_changed":
      return { ...s, autoApproveMode: ev.enabled };

    case "agent_mode_changed":
      // No log line: the pill's colour is the feedback; a refused toggle emits its own line.
      return { ...s, agentMode: ev.enabled };

    case "sandbox_mode_changed": {
      // Doesn't routinely log (chip colour is the feedback); the exception is
      // the flag being on with no sandbox-exec/bwrap host support, since that
      // must never pass silently — the pill is suppressed there instead (renders effective).
      const next = {
        ...s,
        sandboxMode: ev.enabled,
        sandboxEffective: ev.effective,
        // The same commit point carries the capability set, so the menu and the
        // badge can never describe a different session than the flag does.
        sandboxPermissions: ev.permissions,
        // Mode ON proves host capability either way; OFF says nothing, keep what we knew.
        sandboxAvailable: ev.enabled ? ev.effective : s.sandboxAvailable,
      };
      if (!ev.enabled || ev.effective) return next;
      return {
        ...next,
        finalized: [...s.finalized, {
          kind: "system",
          text: `sandbox mode is on, but ${sandboxBackendText()} — shell commands are running unconfined`,
        }],
      };
    }

    case "tool_progress": {
      if (!ev.id) return s; // no tool call ID to key on (test/subagent context)
      const line = ev.line.endsWith("\n") ? ev.line : ev.line + "\n";
      let text = (s.toolProgress[ev.id] ?? "") + line;
      let lines = (s.toolProgressLines[ev.id] ?? 0) + countNewlines(line);
      // Over the TUI's 5000-line cap, drop TOOL_PROGRESS_TRIM_SLACK lines past
      // it in one go: trimming to exactly 5000 on every line re-copies the
      // whole buffer per line, which took seconds for a 20k-line build log.
      if (lines > TOOL_PROGRESS_MAX_LINES) {
        const drop = lines - TOOL_PROGRESS_MAX_LINES + TOOL_PROGRESS_TRIM_SLACK;
        text = dropLeadingLines(text, drop);
        lines -= drop;
      }
      return {
        ...s,
        toolProgress: { ...s.toolProgress, [ev.id]: text },
        toolProgressLines: { ...s.toolProgressLines, [ev.id]: lines },
        turnActive: true,
      };
    }
    case "ignored":
      return s;

    case "turn_complete":
      return {
        ...s,
        turnHistory: [...s.turnHistory, { ...ev, index: s.turnHistory.length }],
        // Billed terms, matching what `cost_millicents` was priced from:
        // every round-trip's prompt tokens with subagent spend folded in.
        pendingTurnSummary: formatTurnSummary({
          elapsedMs: ev.elapsed_ms,
          promptTokens: ev.billed_prompt_tokens + ev.subagent_prompt_tokens,
          cachedPromptTokens: ev.billed_cache_hit_tokens + ev.subagent_cached_prompt_tokens,
          completionTokens: ev.completion_tokens + ev.subagent_completion_tokens,
          costMillicents: ev.cost_millicents,
        }),
      };

    case "subagent_done": {
      // Collapses to a one-line summary in place (run time, tool count, token
      // split), rather than being dropped and leaving no trace.
      // Captured before the destructuring below drops subagentOutputs.
      const tail = tailLines(s.subagentOutputs[ev.subagent_id]?.text ?? "", TAIL_LINES);
      const collapsed = s.finalized.map((item) =>
        item.kind === "subagent" && item.subagent_id === ev.subagent_id
          ? ({
              kind: "subagent_summary",
              subagent_id: ev.subagent_id,
              model: item.model,
              elapsed_ms: ev.elapsed_ms,
              tool_call_count: ev.tool_call_count,
              prompt_tokens: ev.prompt_tokens,
              completion_tokens: ev.completion_tokens,
            } as const)
          : item
      );
      const { [ev.subagent_id]: _, ...restOutputs } = s.subagentOutputs;
      const { [ev.subagent_id]: _w, ...restWindows } = s.subagentTokenWindows;
      const { [ev.subagent_id]: _t, ...restTps } = s.subagentTps;
      return {
        ...s, finalized: collapsed, subagentOutputs: restOutputs, subagentTokenWindows: restWindows, subagentTps: restTps,
        // A finished subagent's prompt can no longer be answered: drop it, so
        // its modal (and its focused button) cannot linger into the next one.
        pendingApproval: s.pendingApproval?.subagent_id === ev.subagent_id ? null : s.pendingApproval,
        subagentRows: patchRow(s, ev.subagent_id, (r) => ({ ...r, status: "done", action: "done", elapsedMs: ev.elapsed_ms, promptTokens: ev.prompt_tokens, completionTokens: ev.completion_tokens, toolCalls: ev.tool_call_count, costMillicents: ev.cost_millicents ?? null, tail })),
      };
    }

    default: {
      // A wire kind this reducer doesn't know about. Silence here is how
      // `notice` stayed invisible for so long, so make it loud — once per kind
      // — and otherwise leave state untouched.
      const kind = (ev as { kind?: string }).kind ?? "<missing kind>";
      if (!warnedUnhandledKinds.has(kind)) {
        warnedUnhandledKinds.add(kind);
        console.warn(`useAgentStream: unhandled wire event kind "${kind}" (dropped)`);
      }
      return s;
    }
  }
}

export function internalReducer(s: LiveState, action: InternalAction): LiveState {
  if (action.kind === "__reset__") return emptyLive();
  if (action.kind === "__clear_approval__") {
    // Addressed: clear only the request that was answered. A newer prompt
    // that arrived while the answer was in flight stays up.
    if (action.requestId !== undefined && s.pendingApproval?.request_id !== action.requestId) return s;
    return { ...s, pendingApproval: null };
  }
  // Drop the live transcript (streamed + finalized items) while keeping the
  // session alive and its tick counters intact. Used after a branch switch:
  // the reloaded history already includes everything, and the live items
  // belonged to the branch we just switched away from.
  if (action.kind === "__clear_transcript__") return { ...s, streaming: "", thinking: "", finalized: [], voiceInterim: null, voiceLevel: 0, subagentOutputs: {}, subagentTokenWindows: {}, subagentTps: {}, subagentRows: {}, subagentItems: {}, pendingSpawnPrompts: [], plans: [], editStartsByCallId: {}, toolProgress: {}, toolProgressLines: {}, toolCallProgress: {} };
  // Optimistically echo the just-sent prompt into the transcript. No backend
  // AgentEvent carries the user's own message (the stream is assistant-only), so
  // — like the TUI, which renders the prompt on submit — the GUI appends it
  // here. Threading it through `finalized` (not a side list) keeps it correctly
  // ordered against the assistant turns that follow, across multiple turns in
  // one session.
  if (action.kind === "__echo_user__") return { ...s, finalized: [...s.finalized, { kind: "user", text: action.text, images: action.images }] };
  // send_message rejected — flag the just-echoed message as unsent.
  if (action.kind === "__mark_send_failed__") {
    const last = s.finalized[s.finalized.length - 1];
    if (!last || last.kind !== "user") return s;
    const finalized = s.finalized.slice(0, -1).concat({ ...last, unsent: true });
    return { ...s, finalized };
  }
  if (action.kind === "__set_turn_history__") return { ...s, turnHistory: action.turnHistory };
  if (action.kind === "__goal_status__") return { ...s, goalActive: action.goalActive, goalPaused: action.goalPaused };
  if (action.kind === "__restore_modes__") return { ...s, planMode: action.plan, planConfirmed: action.plan, autoApproveMode: action.autoApprove, agentMode: action.agent };
  if (action.kind === "__set_plan_mode__") return { ...s, planMode: action.enabled };
  if (action.kind === "__set_auto_approve_mode__") return { ...s, autoApproveMode: action.enabled };
  // effective is derived here, not passed in, so the "never outrun what the
  // host can enforce" rule lives in one place, not every call site.
  if (action.kind === "__set_sandbox_mode__") return { ...s, sandboxMode: action.enabled, sandboxAvailable: action.available, sandboxEffective: action.enabled && action.available, sandboxPermissions: action.permissions ?? s.sandboxPermissions };
  // The menu's optimistic paint: one field flipped, the rest as the user sees
  // them. Never derives `effective` — that is the master row's business.
  if (action.kind === "__set_sandbox_permissions__") return { ...s, sandboxPermissions: action.permissions };
  return liveReducer(s, action as WireEvent);
}

export type LiveStateWithActions = LiveState & {
  clearApproval: (requestId?: string) => void;
  clearTranscript: () => void;
  bindSession: (id: string) => void;
  /** Repaint what a page that missed events cannot know: modes and the open prompt. */
  restore: (a: AttachedSession) => void;
  restoreModes: (a: AttachedSession) => void;
  echoUser: (text: string, images: string[]) => void;
  markSendFailed: () => void;
  refreshTurnHistory: () => void;
  setPlanMode: (enabled: boolean) => void;
  setAutoApproveMode: (enabled: boolean) => void;
  // Takes host capability, not effective: both callers know `available`, and
  // letting the reducer derive effective keeps a caller from lighting the
  // pill on a host with no backend.
  setSandboxMode: (enabled: boolean, available: boolean) => void;
  /** Optimistic paint of the 🛡 menu; the confirming event is authoritative. */
  setSandboxPermissions: (permissions: SandboxPermissions) => void;
};

const modesOf = (a: AttachedSession): InternalAction =>
  ({ kind: "__restore_modes__", plan: a.plan_mode, autoApprove: a.auto_approve_mode, agent: a.agent_mode });

export function useAgentStream(sessionId: string | null): LiveStateWithActions {
  const [state, dispatch] = useReducer(internalReducer, undefined, emptyLive);
  // Session the listener currently accepts events for; a ref so the single
  // lifetime listener can retarget synchronously (see bindSession below).
  const sidRef = useRef<string | null>(sessionId);
  // Per-session turn phase driving the audio cues; ref alongside sidRef so the
  // listener advances it without re-subscribing. Reset to "idle" on bind/change.
  const phaseRef = useRef<TurnPhase>("idle");
  // Whether a /goal loop is active on this session; when true, sound cues are
  // suppressed except the run's first/last. Set from each event's goal_active field.
  const goalActiveRef = useRef<boolean>(false);
  // Bumped by every mode paint or event, so a slower bind-time snapshot never overwrites one.
  const modeEpochRef = useRef(0);

  // Reset + retarget when sessionId settles to a value the ref doesn't hold
  // (tab-switch/reset path). Skipped when sidRef is already in sync, which is
  // what lets a prompt echoed right after bindSession survive this effect.
  useEffect(() => {
    if (sidRef.current === sessionId) return;
    sidRef.current = sessionId;
    phaseRef.current = "idle";
    goalActiveRef.current = false;
    dispatch({ kind: "__reset__" } as InternalAction);
  }, [sessionId]);

  // Seed the sandbox flag from the backend on session open. Unlike every
  // other mode (which starts off and learns from events), a project with
  // sandbox = true opens already confined with no change event to announce
  // it; without this the chip would read "off" and a first click would
  // disable it while appearing to enable it. `available` is fetched in the
  // same round-trip for an exact optimistic toggle.
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    sandboxState(sessionId)
      .then((st) => {
        // Drop a response for a session this hook no longer shows.
        if (cancelled || sidRef.current !== sessionId) return;
        dispatch({
          kind: "__set_sandbox_mode__",
          enabled: st.enabled,
          available: st.available,
          permissions: st.permissions,
        } as InternalAction);
      })
      .catch((err) => {
        // Not swallowed: a security control silently reading "off" over a
        // confined session is the bug this seed exists to prevent.
        if (cancelled) return;
        console.warn(`useAgentStream: sandbox_state failed for ${sessionId} — the sandbox chip may understate the session's real state:`, err);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // Subscribe ONCE for the pane's lifetime, filtering by sidRef. A
  // per-sessionId subscription re-attaches through async listen()'s IPC
  // round-trip on every change, and Tauri events have no backlog — so a
  // lazily-opened session's early events (first token, an approval the agent
  // blocks on) would be dropped, stranding the turn. A mount-time listener
  // gated by sidRef is already live before any session opens.
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen<Record<string, unknown>>("agent_event", (e) => {
      if (e.payload["session_id"] === sidRef.current) {
        const ev = e.payload as unknown as WireEvent;
        if (ev.kind.endsWith("_mode_changed")) modeEpochRef.current++;
        dispatch(ev);
        if (ev.kind === "turn_complete") {
          recordTurnComplete(sidRef.current ?? "", ev).catch((err) =>
            console.error("Failed to record turn:", err)
          );
        }
        const goalActive = (e.payload as Record<string, unknown>)["goal_active"] as boolean;
        const goalPaused = (e.payload as Record<string, unknown>)["goal_paused"] as boolean;
        const goalJustStarted = goalActive && !goalActiveRef.current;
        const goalJustEnded = !goalActive && goalActiveRef.current;
        goalActiveRef.current = goalActive;
        dispatch({ kind: "__goal_status__", goalActive, goalPaused } as InternalAction);

        // Play at most one cue per event; a goal loop only sounds at its
        // start/end boundary, its intermediate events stay silent.
        if (goalJustStarted) {
          phaseRef.current = "engaged";
          playSound("engage");
        } else if (goalJustEnded) {
          phaseRef.current = "done";
          playSound("end_transmission");
        } else if (!goalActive) {
          const [next, sound] = decideSound(phaseRef.current, ev);
          phaseRef.current = next;
          if (sound) playSound(sound);
        }
      }
    }).then((fn) => { if (cancelled) { fn(); } else { unlisten = fn; } });
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  const clearApproval = useCallback((requestId?: string) => {
    dispatch({ kind: "__clear_approval__", requestId } as InternalAction);
  }, []);

  const clearTranscript = useCallback(() => {
    dispatch({ kind: "__clear_transcript__" } as InternalAction);
  }, []);

  // Fetch turn history from the backend store; called after a session
  // bind/reset so it survives tab switches (which wipe reducer state).
  const refreshTurnHistory = useCallback(() => {
    const sid = sidRef.current ?? "";
    getTurnHistory(sid)
      .then((result) => {
        if ((sidRef.current ?? "") === sid) dispatch({ kind: "__set_turn_history__", turnHistory: result } as InternalAction);
      })
      .catch((err) => console.error("Failed to fetch turn history:", err));
  }, []);

  // Retarget the live filter the instant a session id is known: call right
  // after open_session/new_session returns, before dispatching backend work
  // on that id. Updates sidRef synchronously (the [sessionId] effect would
  // catch up too late for a turn emitting immediately). Resets live state and
  // fetches turn history.
  const bindSession = useCallback((id: string) => {
    sidRef.current = id;
    phaseRef.current = "idle";
    goalActiveRef.current = false;
    dispatch({ kind: "__reset__" } as InternalAction);
    refreshTurnHistory();
    // An agent that was already running can have a mode on, with no event to say so.
    const epoch = modeEpochRef.current;
    attachSession(null, id)
      .then((a) => { if (a && sidRef.current === id && modeEpochRef.current === epoch) dispatch(modesOf(a)); })
      .catch((err) => console.error("attach_session failed:", err));
  }, [refreshTurnHistory]);

  const restoreModes = useCallback((a: AttachedSession) => dispatch(modesOf(a)), []);

  const restore = useCallback((a: AttachedSession) => {
    dispatch(modesOf(a));
    if (a.approval) dispatch(a.approval as unknown as InternalAction);
    // Mid-turn, a prompt may have arrived after this snapshot was taken: keep it.
    else if (!a.turn_active) dispatch({ kind: "__clear_approval__" });
  }, []);

  // Call right after bindSession/setSessionId (after any open-time reset) and
  // around the backend send_message; the assistant reply appends on its own.
  const echoUser = useCallback((text: string, images: string[]) => {
    dispatch({ kind: "__echo_user__", text, images } as InternalAction);
  }, []);

  const markSendFailed = useCallback(() => {
    dispatch({ kind: "__mark_send_failed__" } as InternalAction);
  }, []);

  const setPlanMode = useCallback((enabled: boolean) => {
    modeEpochRef.current++;
    dispatch({ kind: "__set_plan_mode__", enabled } as InternalAction);
  }, []);

  const setAutoApproveMode = useCallback((enabled: boolean) => {
    modeEpochRef.current++;
    dispatch({ kind: "__set_auto_approve_mode__", enabled } as InternalAction);
  }, []);

  const setSandboxMode = useCallback((enabled: boolean, available: boolean) => {
    dispatch({ kind: "__set_sandbox_mode__", enabled, available } as InternalAction);
  }, []);

  const setSandboxPermissions = useCallback((permissions: SandboxPermissions) => {
    dispatch({ kind: "__set_sandbox_permissions__", permissions } as InternalAction);
  }, []);

  return { ...state, clearApproval, clearTranscript, bindSession, restore, restoreModes, echoUser, markSendFailed, refreshTurnHistory, setPlanMode, setAutoApproveMode, setSandboxMode, setSandboxPermissions };
}
