import { useEffect, useRef, useState } from "react";
import { listBranches, listGoals, statusSnapshot } from "../bridge/commands";
import type { StatusSnapshot, BranchDto, LiveGoal } from "../types";
import type { LiveStateWithActions } from "../hooks/useAgentStream";
import type { TimeRange } from "./CostPanel";
import {
  fmtTokens,
  formatDuration,
  providerLabel,
  estimateOutputTokens,
  pushRateSample,
  windowRate,
  streamDeltaTokens,
  type RateSample,
  ctxColor,
  capabilityColor,
  pillPalette,
  lightenPalette,
} from "../lib/statusFormat";
import { Pill } from "./Pill";
import { SpinningRing } from "./SpinningRing";
import { Tooltip } from "./Tooltip";
import { useThemeStore } from "../stores/theme";
import { buttonTooltip } from "./SandboxMenu";
import { resolveUiThemeColors, relativeLuminance, mixColors } from "../theme/uiTheme";

// invoke<T[]>()'s type param is a claim, not a check — a resolved `null`
// (Option::None, a serialization change) flows straight into `.length` and
// blanks the bar; `.catch` never sees it since the promise didn't reject.
function asArray<T>(value: T[] | null | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

export function StatusBar({
  live,
  cwd,
  sessionPath,
  serverUrl,
  model,
  recording,
  reloadTick,
  statusRefreshTick,
  onVoiceClick,
  onProviderClick,
  agentMode,
  onModelClick,
  onGoalsClick,
  onCostClick,
  onTurnsClick,
  onBranchesClick,
  onLspClick,
  onModeClick,
  onContextClick,
}: {
  live: LiveStateWithActions;
  cwd: string;
  sessionPath?: string;
  serverUrl: string | null;
  model: string | null;
  recording: boolean;
  reloadTick: number;
  // Bumped by the parent to force an out-of-band snapshot re-fetch (e.g. after /context changes the length).
  statusRefreshTick?: number;
  onVoiceClick?: () => void;
  onProviderClick?: () => void;
  agentMode: boolean;
  onModelClick?: () => void;
  // Entry point into the goal dashboard: every goal pill is a button for it.
  onGoalsClick?: () => void;
  // Every other pill with a modal behind it is a button for that modal. The
  // cost pills name the CostPanel range their own number belongs to, so the
  // session pill cannot land on the monthly view.
  onCostClick?: (range: TimeRange) => void;
  onTurnsClick?: () => void;
  onBranchesClick?: () => void;
  onLspClick?: () => void;
  // The three mode pills and the CTX bar. The mode menu belongs to the composer
  // (see `data-mode-menu` below); the CTX bar opens the compaction settings,
  // where the autocompact threshold its own figure gates is set.
  onModeClick?: () => void;
  onContextClick?: () => void;
}) {
  const [snapshot, setSnapshot] = useState<StatusSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [branches, setBranches] = useState<BranchDto[]>([]);
  const [liveGoals, setLiveGoals] = useState<LiveGoal[]>([]);
  // Hover cue for the CTX bar, which is a click target but not a pill: it
  // carries its own colours, so it underlines instead of swapping background.
  const [ctxHover, setCtxHover] = useState(false);
  const [, setTick] = useState(0); // re-render driver for spinner/elapsed
  const turnStartRef = useRef<number>(0);
  // Trailing-window rate state, one pair per stream (as in the TUI):
  // timestamped token deltas, divided by the time
  // actually spent streaming inside the window.
  const outSamplesRef = useRef<RateSample[]>([]);
  const reasoningSamplesRef = useRef<RateSample[]>([]);
  // Previous stream value, to size the delta and to bank a segment when it flushes.
  const outPrevRef = useRef<string>("");
  const reasoningPrevRef = useRef<string>("");
  // Tokens from already-flushed segments of this turn.
  const outDoneRef = useRef<number>(0);
  const reasoningDoneRef = useRef<number>(0);

  // Re-renders (and recolors every pill) the moment the user switches theme preset.
  const appearance = useThemeStore((s) => s.appearance);
  const colors = resolveUiThemeColors(appearance);
  // Raw slots are deep on light themes; CTX bar text uses them as-is, but pill
  // backgrounds get a pale tint there so black pill text stays readable.
  const slot = pillPalette(colors);
  const light = relativeLuminance(colors.bg_main) > 0.5;
  const palette = light ? lightenPalette(slot) : slot;
  // Lighten the grey inactive slot on light themes so the CTX track reads as a groove, not a panel.
  const ctxTrackBg = light ? mixColors(slot.inactive, "#ffffff", 0.25) : slot.inactive;

  // Re-fetch on provider/model change and at each turn end.
  useEffect(() => {
    if (!serverUrl || !model) return;
    let cancelled = false;
    // Each finished turn already carries the price it was
    // actually billed at (`cost_millicents`, priced with whatever model was
    // live for that turn) — sum those instead of re-pricing the session's
    // raw token totals at the CURRENT model/rate, which is wrong the moment
    // the session switches models mid-way. Only turns with no stored price
    // (legacy) go into the unpriced remainder for a current-rate estimate.
    let sessionCostMillicents = 0;
    let unpricedPromptTokens = 0;
    let unpricedCompletionTokens = 0;
    let unpricedRequestCount = 0;
    let unpricedCachedPromptTokens = 0;
    for (const t of live.turnHistory ?? []) {
      if (t.cost_millicents != null) {
        sessionCostMillicents += t.cost_millicents;
      } else {
        unpricedPromptTokens += t.prompt_tokens + t.subagent_prompt_tokens;
        unpricedCompletionTokens += t.completion_tokens + t.subagent_completion_tokens;
        unpricedRequestCount += 1;
        unpricedCachedPromptTokens += t.prompt_cache_hit_tokens ?? 0;
      }
    }
    statusSnapshot(
      cwd,
      serverUrl,
      model,
      sessionCostMillicents,
      unpricedPromptTokens,
      unpricedCompletionTokens,
      unpricedRequestCount,
      unpricedCachedPromptTokens,
    )
      .then((s) => {
        if (cancelled) return;
        setSnapshot(s);
        setError(null);
      })
      .catch((e) => {
        if (!cancelled) setError(String(e));
      });
    return () => {
      cancelled = true;
    };
    // Keyed on turnEndedTick, not the session-token fields, to fetch once per turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverUrl, model, cwd, live.turnEndedTick, statusRefreshTick]);

  // Re-read after a confirmed branch switch.
  useEffect(() => {
    if (!sessionPath) {
      setBranches([]);
      return;
    }
    let cancelled = false;
    listBranches(sessionPath)
      .then((b) => {
        if (!cancelled) setBranches(asArray(b));
      })
      .catch(() => {
        if (!cancelled) setBranches([]);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionPath, reloadTick]);

  // Poll the process-wide goal registry — goals can start/stop outside this session's event stream.
  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      listGoals()
        .then((g) => {
          if (!cancelled) setLiveGoals(asArray(g));
        })
        .catch(() => {
          if (!cancelled) setLiveGoals([]);
        });
    };
    poll();
    const id = setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [live.turnEndedTick]);

  // Record turn start, tick every 1s to refresh elapsed/TPS text (spinner itself animates via CSS).
  useEffect(() => {
    if (!live.turnActive) return;
    turnStartRef.current = Date.now();
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [live.turnActive]);

  // Feed the two rate windows. Both streams are cumulative strings that flush to
  // "" at every tool call, so a turn-long elapsed as the divisor would read 0 for
  // the rest of the turn: take a delta against the previous value and measure it
  // over the trailing window instead. `*DoneRef` keeps the turn total across the
  // segments that have already flushed.
  useEffect(() => {
    if (!live.turnActive) {
      outSamplesRef.current = [];
      outPrevRef.current = "";
      outDoneRef.current = 0;
      return;
    }
    const n = streamDeltaTokens(outPrevRef.current, live.streaming);
    if (!live.streaming && outPrevRef.current) {
      outDoneRef.current += estimateOutputTokens(outPrevRef.current);
    }
    outPrevRef.current = live.streaming;
    if (n > 0) {
      const now = Date.now();
      pushRateSample(outSamplesRef.current, n, now);
    }
  }, [live.streaming, live.turnActive]);

  useEffect(() => {
    if (!live.turnActive) {
      reasoningSamplesRef.current = [];
      reasoningPrevRef.current = "";
      reasoningDoneRef.current = 0;
      return;
    }
    const n = streamDeltaTokens(reasoningPrevRef.current, live.thinking);
    if (!live.thinking && reasoningPrevRef.current) {
      reasoningDoneRef.current += estimateOutputTokens(reasoningPrevRef.current);
    }
    reasoningPrevRef.current = live.thinking;
    if (n > 0) {
      const now = Date.now();
      pushRateSample(reasoningSamplesRef.current, n, now);
    }
  }, [live.thinking, live.turnActive]);

  // A pill is a button only when its modal can actually open: an `onClick`
  // that does nothing still paints a pointer cursor and a `button` role.
  const openCost = (range: TimeRange) =>
    onCostClick ? () => onCostClick(range) : undefined;

  const left: React.ReactNode[] = [];
  const right: React.ReactNode[] = [];

  // The three mode pills raise the composer's mode menu rather than a second
  // copy of it. `data-mode-menu` is the marker that menu's outside-click closer
  // skips, so a second click on a pill toggles the menu shut instead of closing
  // it on mousedown and reopening it on click.
  if (agentMode) {
    left.push(
      <Tooltip key="agent" content="All tool calls execute without approval. The agent can read, write, and execute arbitrary commands.\n\nClick for the mode selector (🚨 Agent).">
        <span data-mode-menu>
          <Pill bg={palette.error} onClick={onModeClick}>AGENT MODE (no approvals)</Pill>
        </span>
      </Tooltip>
    );
  }

  // Agent-side truth via plan_mode_changed events: exit_plan_mode can end the phase without a toolbar toggle.
  if (live.planMode) {
    left.push(
      <Tooltip key="planmode" content="Read-only planning phase: the agent may read and search but not edit files or run mutating commands. It will present a plan for your approval.\n\nClick for the mode selector (📋 Plan).">
        <span data-mode-menu>
          <Pill bg={palette.user} onClick={onModeClick}>PLAN MODE (read-only)</Pill>
        </span>
      </Tooltip>
    );
  }

  if (live.autoApproveMode) {
    left.push(
      <Tooltip key="autoapprove" content="Tools inside the project directory and trusted subdirectories are auto-approved. Calls outside the project still show approval prompts.\n\nClick for the mode selector (🔒 Auto-approve).">
        <span data-mode-menu>
          <Pill bg={palette.warning} onClick={onModeClick}>AUTO-APPROVE (cwd)</Pill>
        </span>
      </Tooltip>
    );
  }

  // Gated on sandboxEffective, never sandboxMode: on a host with no sandbox-exec/bwrap the flag
  // can be on while nothing is confined.
  if (live.sandboxEffective) {
    // The same one-line summary the 🛡 button's tooltip uses, so the pill and
    // the menu can never describe different sessions. `+N` counts the
    // permissions wider than the built-in default, which is what the button's
    // badge shows.
    const widened =
      (live.sandboxPermissions.network === "allow" ? 1 : 0) +
      (live.sandboxPermissions.credential_read ? 1 : 0) +
      (live.sandboxPermissions.git_metadata_write ? 1 : 0);
    left.push(
      <Tooltip key="sandbox" content={buttonTooltip(true, true, live.sandboxPermissions)}>
        <Pill bg={palette.success}>{widened ? `SANDBOX +${widened}` : "SANDBOX"}</Pill>
      </Tooltip>
    );
  }

  if (!snapshot && !error) {
    left.push(
      <Tooltip key="ctx-connecting" content={`Connecting to ${serverUrl ? providerLabel(serverUrl) : "provider"}…`}>
        <Pill bg={palette.user}>
          [~] connecting to {serverUrl ? providerLabel(serverUrl) : "provider"}…
        </Pill>
      </Tooltip>
    );
  } else if (error) {
    left.push(
      <Tooltip key="ctx-error" content={error}>
        <Pill bg={palette.warning}>
          [!] {error}
        </Pill>
      </Tooltip>
    );
  } else if (snapshot && snapshot.context_length && snapshot.context_length > 0) {
    const confirmed = live.lastUsage?.total ?? 0;
    const liveTotal = live.turnActive ? confirmed + estimateOutputTokens(live.streaming) : confirmed;
    const pct = Math.min(100, Math.max(0, (liveTotal / snapshot.context_length) * 100));
    const barColor = ctxColor(pct, slot);
    // Backend inferred usage rather than reading it; this figure gates autocompact, so mark it. Mirrors the TUI's `~` prefix.
    const ctxEstimated = live.lastUsage?.estimated === true;

    left.push(
      <Tooltip key="ctx" content={`${ctxEstimated ? "≈" : ""}${fmtTokens(liveTotal)} / ${fmtTokens(snapshot.context_length)} tokens (${Math.round(pct)}%) · Context limit: ${fmtTokens(snapshot.context_length)}${ctxEstimated ? " · estimated — this provider did not report usage" : ""}\n\nClick for the compaction settings — the autocompact threshold this figure fires, the prune floor and the compaction model.`}>
        <span
          role={onContextClick ? "button" : undefined}
          tabIndex={onContextClick ? 0 : undefined}
          onClick={onContextClick}
          onKeyDown={
            onContextClick
              ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onContextClick(); } }
              : undefined
          }
          onPointerEnter={() => setCtxHover(true)}
          onPointerLeave={() => setCtxHover(false)}
          style={{
            fontSize: 10,
            whiteSpace: "nowrap",
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            cursor: onContextClick ? "pointer" : undefined,
            textDecoration: ctxHover && onContextClick ? "underline" : undefined,
          }}
        >
          <span style={{ color: barColor, fontWeight: 700 }}>CTX</span>
          <span
            style={{
              display: "inline-block",
              width: 80,
              height: 18,
              borderRadius: 9,
              background: ctxTrackBg,
              overflow: "hidden",
              position: "relative",
              verticalAlign: "middle",
            }}
          >
            <span
              style={{
                display: "block",
                height: "100%",
                width: `${pct}%`,
                background: barColor,
                transition: "width 0.3s ease, background 0.3s ease",
              }}
            />
          </span>
          <span style={{ color: barColor, fontWeight: 700 }}>{ctxEstimated ? "~" : ""}{Math.round(pct)}%</span>
        </span>
      </Tooltip>
    );
  } else {
    left.push(
      <Tooltip key="ctx-missing" content="Context length is not configured for this provider. Set context_length in project settings or provider config.">
        <Pill bg={palette.error}>Missing Context Length</Pill>
      </Tooltip>
    );
  }

  if (snapshot?.session_cost) {
    left.push(
      <Tooltip key="session-cost" content={`Session cost: ${snapshot.session_cost}\n\nClick for this session's cost breakdown.`}>
        <Pill bg={palette.user} onClick={openCost("session")}>{snapshot.session_cost}</Pill>
      </Tooltip>
    );
  }

  if (snapshot?.openrouter_remaining != null) {
    left.push(
      <Tooltip key="or" content={`OpenRouter prepaid balance: $${snapshot.openrouter_remaining.toFixed(2)}`}>
        <Pill bg={palette.info}>${snapshot.openrouter_remaining.toFixed(2)}</Pill>
      </Tooltip>
    );
  }

  // Conversation-tree branches, not git.
  const active = branches.find((b) => b.is_active);
  if (branches.length > 0 && active) {
    const raw = (active.preview?.trim() || active.branch_id) ?? "";
    const label = raw.length > 24 ? `${raw.slice(0, 23)}…` : raw;
    left.push(
      <Tooltip key="branch" content={`Branch: ${raw}\nMessages: ${active.message_count}\nTip: ${active.tip_id}\n\nClick for the branch tree.`}>
        <Pill bg={palette.thinking} onClick={onBranchesClick}>
          {branches.length > 1 ? `${branches.length}:${label}` : label}
        </Pill>
      </Tooltip>
    );
  }

  // Prefer last turn's usage (+ live estimate while streaming), else session totals.
  {
    const inTok = live.lastUsage?.prompt ?? live.sessionPromptTokens;
    const baseOut = live.lastUsage?.completion ?? live.sessionCompletionTokens;
    const outTok = live.turnActive ? baseOut + estimateOutputTokens(live.streaming) : baseOut;
    left.push(
      <Tooltip key="inout" content={`Prompt: ${fmtTokens(inTok)} tokens\nCompletion: ${fmtTokens(outTok)} tokens\nTotal: ${fmtTokens(inTok + outTok)} tokens\nRequests: ${live.sessionRequestCount}\n\nClick for the per-turn breakdown.`}>
        <Pill bg={palette.warning} onClick={onTurnsClick}>
          {fmtTokens(inTok)} IN · {fmtTokens(outTok)} OUT
        </Pill>
      </Tooltip>
    );
  }

  // Mutually exclusive: goal_active only true while occupied, goal_paused only after a terminal event clears it.
  if (live.goalActive) {
    left.push(
      <Tooltip key="goal-active" content="Goal autonomous loop is actively running. Click for the stage, branch, worktree, iteration and last acceptance-gate result.">
        <Pill bg={palette.success} onClick={onGoalsClick}>Goal Active</Pill>
      </Tooltip>
    );
  } else if (live.goalPaused) {
    left.push(
      <Tooltip key="goal-paused" content="A goal was interrupted and can be resumed with /resumegoal. Click to inspect the run.">
        <Pill bg={palette.warning} onClick={onGoalsClick}>Goal Paused</Pill>
      </Tooltip>
    );
  }

  if (liveGoals.length > 0) {
    const title = liveGoals
      .map((g) => `${g.branch} — ${g.stage} (${g.driver})`)
      .join("\n");
    left.push(
      <Tooltip key="live-goals" content={`Live goals across all drivers:\n${title}\n\nClick to open the goal dashboard.`}>
        <Pill bg={palette.info} onClick={onGoalsClick}>
          {liveGoals.length} live goal{liveGoals.length === 1 ? "" : "s"}
        </Pill>
      </Tooltip>
    );
  }

  if (live.turnActive) {
    const now = Date.now();
    const elapsedSecs = Math.max(1, now - turnStartRef.current) / 1000;
    // OUT/S is content only; reasoning gets its own pill below. Both are rates
    // over the trailing window, so they decay while the other stream runs.
    const streamedTokens = outDoneRef.current + estimateOutputTokens(live.streaming);
    const tps = windowRate(outSamplesRef.current, now);
    const reasoningTokens = reasoningDoneRef.current + estimateOutputTokens(live.thinking);
    const rps = windowRate(reasoningSamplesRef.current, now);


    left.push(
      <Tooltip key="thinking" content={`Elapsed: ${formatDuration(elapsedSecs)}\nOUT/S: ${tps} tokens/s over the last 10s\nStreamed this turn: ${fmtTokens(streamedTokens)} tokens (estimated)`}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <SpinningRing deg={0} height={18} color={slot.info} />
          <Pill bg={colors.bg_bar}>
            {tps} OUT/S · {formatDuration(elapsedSecs)}
          </Pill>
        </span>
      </Tooltip>
    );

    if (reasoningTokens > 0) {
      left.push(
        <Tooltip key="reasoning" content={`Reasoning throughput.\nRSN/S: ${rps} tokens/s over the last 10s\nReasoned this turn: ${fmtTokens(reasoningTokens)} tokens (estimated)`}>
          <Pill bg={colors.bg_bar}>{rps} RSN/S</Pill>
        </Tooltip>
      );
    }
  } else {
    left.push(
      <Tooltip key="voice" content={recording ? "Recording… Click to stop and submit." : "Click to toggle voice input. Speak your prompt instead of typing."}>
        <Pill bg={recording ? palette.success : palette.assistant} onClick={onVoiceClick}>
          {recording ? "Listening…" : "Voice"}
        </Pill>
      </Tooltip>
    );
  }

  if (snapshot && snapshot.lsp_summary !== "(none)") {
    left.push(
      <Tooltip key="lsp" content={`Language Server Protocol: ${snapshot.lsp_summary}\n\nClick for the language-server configuration.`}>
        <Pill bg={palette.info} onClick={onLspClick}>LSP {snapshot.lsp_summary}</Pill>
      </Tooltip>
    );
  }

  if (serverUrl) {
    right.push(
      <Tooltip key="provider" content={`Provider: ${serverUrl}\nModel: ${model ?? "none"}`}>
        <Pill bg={palette.system} onClick={onProviderClick}>{providerLabel(serverUrl)}</Pill>
      </Tooltip>
    );
  }
  if (model) {
    right.push(
      <Tooltip key="model" content={`Model: ${model}\nCapability: ${snapshot?.model_capability ?? "normal"}\nContext: ${snapshot?.context_length ? `${fmtTokens(snapshot.context_length)} tokens` : "not set"}`}>
        <Pill bg={capabilityColor(snapshot?.model_capability ?? "normal", palette)} onClick={onModelClick}>
          {model}
        </Pill>
      </Tooltip>
    );
  }

  if (snapshot?.accumulated_cost) {
    right.push(
      <Tooltip key="acc" content={`Total accumulated cost across all sessions: ${snapshot.accumulated_cost}\n\nClick for the all-time breakdown.`}>
        <Pill bg={palette.warning} onClick={openCost("all-time")}>{snapshot.accumulated_cost}</Pill>
      </Tooltip>
    );
  }

  if (live.sessionTotalTokens > 0) {
    right.push(
      <Tooltip key="session" content={`Session — Prompt: ${fmtTokens(live.sessionPromptTokens)}\nCompletion: ${fmtTokens(live.sessionCompletionTokens)}\nTotal: ${fmtTokens(live.sessionTotalTokens)}\nRequests: ${live.sessionRequestCount}\n\nClick for the per-turn breakdown.`}>
        <Pill bg={palette.user} onClick={onTurnsClick}>S {fmtTokens(live.sessionTotalTokens)}</Pill>
      </Tooltip>
    );
  }

  const monthlyTotal = snapshot
    ? snapshot.monthly_prompt_tokens + snapshot.monthly_completion_tokens
    : 0;
  if (snapshot && monthlyTotal > 0) {
    if (snapshot.monthly_cost) {
      right.push(
        <Tooltip key="monthly-cost" content={`Monthly cost: ${snapshot.monthly_cost}\n\nClick for the monthly breakdown.`}>
          <Pill bg={palette.thinking} onClick={openCost("month")}>{snapshot.monthly_cost}</Pill>
        </Tooltip>
      );
    }
    right.push(
      <Tooltip key="monthly" content={`Monthly — Prompt: ${fmtTokens(snapshot.monthly_prompt_tokens)}\nCompletion: ${fmtTokens(snapshot.monthly_completion_tokens)}\nTotal: ${fmtTokens(monthlyTotal)}\nRequests: ${snapshot.monthly_request_count}\n\nClick for the monthly breakdown.`}>
        <Pill bg={palette.thinking} onClick={openCost("month")}>M {fmtTokens(monthlyTotal)}</Pill>
      </Tooltip>
    );
  }


  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 6,
        flexWrap: "nowrap",
        overflow: "hidden",
        padding: "3px 10px",
        background: "var(--chrome-bg-bar)",
        borderTop: "1px solid var(--chrome-border)",
        fontFamily: "var(--ui-mono)",
      }}
    >
      {/* Left cluster truncates instead of pushing right off-screen — GUI analog of the TUI's defensive clip. */}
      <div style={{ display: "flex", alignItems: "center", gap: 6, overflow: "hidden", minWidth: 0 }}>
        {left}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>{right}</div>
    </div>
  );
}
