import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  approveTool,
  attachSession,
  sandboxState,
  setAgentMode as setAgentModeCommand,
  setAutoApproveMode,
  setPlanMode,
  setSandboxMode,
  setSandboxPermissions,
} from "../../bridge/commands";
import type { SandboxState, Tab } from "../../types";
import { useConversationState } from "./useConversationState";
import { ConversationToolbar } from "./ConversationToolbar";
import { Composer } from "../Composer";
import { ApprovalModal } from "../ApprovalModal";
import { ProviderPanel } from "../ProviderPanel";
import { ParallelPanel } from "../ParallelPanel";
import { GoalPanel } from "../GoalPanel";
import { fmtInvokeError } from "../../lib/invokeError";
import { ExtensionsPanel } from "../ExtensionsPanel";
import { OnboardingPanel } from "../OnboardingPanel";
import { LspPanel } from "../LspPanel";
import { BranchPanel } from "../BranchPanel";
import { ReviewPanel } from "../ReviewPanel";
import { McpPanel } from "../McpPanel";
import { ToolsModal } from "../ToolsModal";
import { TimeLimitModal } from "../TimeLimitModal";
import { TrustedDirsModal } from "../TrustedDirsModal";
import { PermissionRulesModal } from "../PermissionRulesModal";
import { ErrorsModal } from "../ErrorsModal";
import { TurnsModal } from "../TurnsModal";
import { FileBrowserPanel } from "../FileBrowserPanel";
import { StatusBar } from "../StatusBar";
import { DockFrame, DockSlot } from "../DockFrame";
import { TasksPanel } from "../TasksPanel";
import { SubagentsPanel } from "../SubagentsPanel";
import { SubagentView } from "../SubagentView";
import { BackgroundJobsPanel } from "../BackgroundJobsPanel";
import { PromptQueue } from "../PromptQueue";
import { HistorySearchModal } from "../HistorySearchModal";
import { pathRelative } from "../../lib/path";
import { FindBar } from "../FindBar";
import { FindContext } from "../../lib/findContext";
import { UserMessage } from "../messages/UserMessage";
import { AssistantMessage } from "../messages/AssistantMessage";
import { ToolCallBlock } from "../messages/ToolCallBlock";
import { ToolResultBlock } from "../messages/ToolResultBlock";
import { SystemMessage } from "../messages/SystemMessage";

// recharts is only needed when the cost panel is opened; lazy so its
// chunk isn't fetched on every app load. Named export, so re-wrap as default.
const CostPanel = lazy(() =>
  import("../CostPanel").then((m) => ({ default: m.CostPanel })),
);

export function ConversationPane({ tab }: { tab: Tab }) {
  const {
    runSlash,
    openSessionForTab,
    sessionPath,
    cwd,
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
    review,
    setReview,
    setShowBranches,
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
    speakEnabled,
    setSpeakEnabled,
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
    scrollRef,
    contentRef,
    userScrolledUp,
    setUserScrolledUp,
    handleScroll,
    markGesture,
    unpin,
    pendingBranchReload,
    live,
    handleSend,
    handleCancel,
    handleStopBackground,
    handleHandsFreeToggle,
    handleVoiceStart,
    handleVoiceStop,
    handleVoiceCancel,
    recording,
    finalizedItems,
    pendingToolCallItems,
    isEditToolResult,
    refreshProvider,
  } = useConversationState(tab);

  // Session snapshot seeds the initial paint, agent_mode_changed
  // overrides it once it arrives — rendering the agent-confirmed value stops
  // the pill claiming a mode that isn't in force. Plan/auto-approve/sandbox work the same way.
  const shownAgentMode = live.agentMode ?? agentMode;

  const modePick = useRef(0);
  // A queued pick must see a session opened by the one before it.
  const boundSession = useRef(sessionId);
  boundSession.current = sessionId;
  const modeQueue = useRef<Promise<void>>(Promise.resolve());

  // approve_tool can reject (queue full / session gone). Keep
  // the modal open and show it instead of silently parking the turn.
  const [approveError, setApproveError] = useState<string | null>(null);
  useEffect(() => { setApproveError(null); }, [live.pendingApproval]);

  // A subagent card's transcript, shown in the conversation area in place of
  // the main transcript. Null = showing the main transcript. Dropped when its
  // row is gone (session reset) so a stale id can never blank the pane.
  const [viewingId, setViewingId] = useState<number | null>(null);
  const [findQuery, setFindQuery] = useState("");
  const viewedRow = viewingId !== null ? live.subagentRows[viewingId] : undefined;
  useEffect(() => {
    if (viewingId !== null && viewedRow === undefined) setViewingId(null);
  }, [viewingId, viewedRow]);

  // Prologue shared by both sandbox handlers: a fresh chat has no session
  // until the first message, so open one rather than no-oping — and when it was
  // just opened, ask the host for its real state instead of trusting the
  // chip's reset-to-default display.
  const withSandboxSession = async (
    run: (sid: string, st: SandboxState | null) => Promise<void>,
  ) => {
    let sid = sessionId;
    let st: SandboxState | null = null;
    if (!sid) {
      sid = await openSessionForTab();
      if (!sid) {
        setCmdOutputs((p) => [
          ...p,
          { text: "a session is still opening — try the sandbox menu again in a moment", level: "info" },
        ]);
        return;
      }
      st = await sandboxState(sid);
      // A just-opened session can already be confined by the project's
      // `sandbox = true`, and the chip was reset to off — paint the host's
      // answer before the click's target lands, so the menu is never a frame
      // behind reality.
      live.setSandboxMode(st.enabled, st.available);
    }
    await run(sid, st);
  };

  const anySubagentsRunning = Object.values(live.subagentRows).some(
    (r) => r.status === "running",
  );
  const hasTasks = live.plans.some((p) => p.tasks.length > 0);
  const dockHidden = { subagents: !anySubagentsRunning, tasks: !hasTasks };

  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        background: "var(--chrome-bg-main)",
        // minWidth:0 down this column lets it shrink below a wide descendant's
        // min-content width (code block, table, long token) instead of clipping the composer.
        minWidth: 0,
      }}
    >
      <ConversationToolbar
        cwd={cwd}
        soundPopupRef={soundPopupRef}
        soundBtnRef={soundBtnRef}
        soundPopupPortalRef={soundPopupPortalRef}
        showSoundPopup={showSoundPopup}
        setShowSoundPopup={setShowSoundPopup}
        popupPos={popupPos}
        soundEnabled={soundEnabled}
        volume={volume}
        setEnabledFromVolume={setEnabledFromVolume}
        soundHov={soundHov}
        soundHovH={soundHovH}
        speakEnabled={speakEnabled}
        setSpeakEnabled={setSpeakEnabled}
        speakHov={speakHov}
        speakHovH={speakHovH}
        setShowMcp={setShowMcp}
        mcpHov={mcpHov}
        mcpHovH={mcpHovH}
        setShowTools={setShowTools}
        toolsHov={toolsHov}
        toolsHovH={toolsHovH}
        sessionPath={sessionPath}
        setShowBranches={setShowBranches}
        branchHov={branchHov}
        branchHovH={branchHovH}
        setProviderInitialUrl={setProviderInitialUrl}
        setShowProvider={setShowProvider}
        settingsHov={settingsHov}
        settingsHovH={settingsHovH}
        setShowSubagentProvider={setShowSubagentProvider}
        subagentHov={subagentHov}
        subagentHovH={subagentHovH}
        setShowFallbackProvider={setShowFallbackProvider}
        fallbackHov={fallbackHov}
        fallbackHovH={fallbackHovH}
        setShowSecondaryFallbackProvider={setShowSecondaryFallbackProvider}
        secondaryFallbackHov={secondaryFallbackHov}
        secondaryFallbackHovH={secondaryFallbackHovH}
        setShowVisionProxyProvider={setShowVisionProxyProvider}
        visionProxyHov={visionProxyHov}
        visionProxyHovH={visionProxyHovH}
        setShowCompactProvider={setShowCompactProvider}
        compactHov={compactHov}
        compactHovH={compactHovH}
        setShowParallel={setShowParallel}
        parallelHov={parallelHov}
        parallelHovH={parallelHovH}
        setShowLsp={setShowLsp}
        lspHov={lspHov}
        lspHovH={lspHovH}
        showTimeLimit={showTimeLimit}
        setShowTimeLimit={setShowTimeLimit}
        timeLimitHov={timeLimitHov}
        timeLimitHovH={timeLimitHovH}
        setShowTrustedDirs={setShowTrustedDirs}
        trustedDirsHov={trustedDirsHov}
        trustedDirsHovH={trustedDirsHovH}
        setShowPermissionRules={setShowPermissionRules}
        permRulesHov={permRulesHov}
        permRulesHovH={permRulesHovH}
        setShowTurns={setShowTurns}
        turnsHov={turnsHov}
        turnsHovH={turnsHovH}
        setCostView={setCostView}
        costHov={costHov}
        costHovH={costHovH}
        setShowErrors={setShowErrors}
        errorsHov={errorsHov}
        errorsHovH={errorsHovH}
      />

      <DockFrame hosted={["prompt", "subagents", "tasks"]} hidden={dockHidden} testId="conversation-dock">
        {/* Scrollable middle zone — messages live here and nowhere else. It is
            `position: relative` so the floating "Latest" button anchors to the
            bottom of the scroll area (just above the footer), not the window. */}
        <div style={{ flex: 1, position: "relative", minHeight: 0, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          // Only real user input arms the Latest button; reflow/programmatic pins don't fire these.
          onWheel={markGesture}
          onTouchMove={markGesture}
          onPointerDown={markGesture}
          onKeyDown={markGesture}
          style={{
            flex: 1,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            minWidth: 0,
            // Keep scrollTop changing only on explicit scrolls; browser scroll
            // anchoring can otherwise nudge it on reflow.
            overflowAnchor: "none",
          }}
        >
          {/* flex:1 pushes footer down when content is short. `conv-content` scopes
              wide-content containment CSS (main.tsx) so code/tables/images wrap in-bubble. */}
          <div ref={contentRef} className="conv-content" style={{ padding: "12px 16px", display: "flex", flexDirection: "column", gap: 8, flex: 1, minWidth: 0 }}>
          <FindContext.Provider value={findQuery}>
          {viewedRow ? (
            <SubagentView
              row={viewedRow}
              items={live.subagentItems[viewedRow.id] ?? []}
              onClose={() => setViewingId(null)}
            />
          ) : (
            <>
          {/* Shown when the active provider is DeepSeek's own API and now is inside
              a peak window or within 30min before one starts. */}
          {peakStatus?.is_deepseek && (peakStatus.peak || peakStatus.approaching) && (
            <div
              style={{
                fontFamily: "var(--ui-mono)",
                fontSize: 12,
                color: "var(--ui-status-error)",
                background: "var(--ui-danger-bg)",
                border: "1px solid var(--ui-status-error)",
                borderRadius: 4,
                padding: "6px 10px",
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
              }}
            >
              {peakStatus.peak
                ? `⚠ DeepSeek peak-hour pricing is active — it's ${peakStatus.utc_hour}:00 UTC. Peak hours: 01:00–04:00 & 06:00–10:00 UTC; off-peak is 2× cheaper.`
                : `⚠ DeepSeek peak-hour pricing starts in ${peakStatus.minutes_until_peak} min (${peakStatus.utc_hour}:00 UTC). Peak hours: 01:00–04:00 & 06:00–10:00 UTC; off-peak is 2× cheaper.`}
            </div>
          )}
          {/* Static history from load_session */}
        {transcriptLoading && messages.length === 0 && (
          <div
            style={{
              fontFamily: "var(--ui-mono)",
              fontSize: 12,
              color: "var(--ui-text-dim)",
              padding: "8px 0",
            }}
          >
            Loading conversation…
          </div>
        )}
        {messages.map((msg, i) => {
          // The prompt and the agent's own nudges: never shown live, and the TUI skips them too.
          if (msg.role === "system") return null;
          if (msg.role === "user") {
            return <UserMessage key={i} msg={msg} />;
          }
          if (msg.role === "assistant") {
            return (
              <div key={i}>
                <AssistantMessage msg={msg} />
                {msg.tool_calls.map((call, j) => (
                  <ToolCallBlock key={j} call={call} />
                ))}
              </div>
            );
          }
          if (msg.role === "tool") {
            if (isEditToolResult(messages, i)) return null;
            return <ToolResultBlock key={i} msg={msg} />;
          }
          return (
            <div
              key={i}
              style={{
                fontFamily: "var(--ui-mono)",
                fontSize: 11,
                color: "var(--ui-control-surface)",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {msg.text}
            </div>
          );
        })}

        {/* Live finalized items (memoized — reused as-is while tokens stream) */}
        {finalizedItems}

        {/* In-flight tool calls: arguments still streaming, no tool_call event yet */}
        {pendingToolCallItems}

        {/* In-progress streaming text */}
        {(live.streaming || live.thinking) && (
          <AssistantMessage
            streaming
            msg={{
              role: "assistant",
              text: live.streaming,
              reasoning: live.thinking || null,
              tool_calls: [],
              tool_call_id: null,
              images: [],
            }}
          />
        )}

        {cmdOutputs.map((o, i) => (
          <SystemMessage key={`cmd-${i}`} text={o.text} level={o.level} tables={o.tables} />
        ))}

        {voiceOffer && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <SystemMessage text={voiceOffer} level="info" />
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={acceptVoiceOffer}>Download &amp; set up</button>
              <button onClick={() => setVoiceOffer(null)}>Not now</button>
            </div>
          </div>
        )}
            </>
          )}
          </FindContext.Provider>

          </div>
        </div>
        <FindBar tabId={tab.id} query={findQuery} onQuery={setFindQuery} scrollRef={scrollRef} contentRef={contentRef} unpin={unpin} />
        {userScrolledUp && !viewedRow && (
          <button
            onClick={() => {
              setUserScrolledUp(false);
            }}
            style={{
              position: "absolute",
              bottom: 8,
              left: 8,
              background: "var(--ui-accent-primary, #555)",
              color: "#fff",
              border: "none",
              borderRadius: 16,
              padding: "6px 14px",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
              boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
              display: "flex",
              alignItems: "center",
              gap: 4,
              zIndex: 10,
            }}
          >
            ⬇️ Latest
          </button>
        )}
        </div>

        {/* Announced once per turn; a live region on the stream would re-read every token. */}
        <div role="status" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" }}>
          {live.turnEndedTick > 0 && !busy ? "turn finished" : ""}
        </div>

        {/* Docked panels: the prompt area, subagents and tasks can each sit on
            any edge of the tab's output area; the transcript, background jobs
            and status bar stay in the centre. */}
        <DockSlot id="subagents">
        <SubagentsPanel
          rows={live.subagentRows}
          outputs={live.subagentOutputs}
          viewingId={viewedRow ? viewedRow.id : null}
          onSelect={(id) => setViewingId((cur) => (cur === id ? null : id))}
        />
        </DockSlot>
        <DockSlot id="tasks">
        <TasksPanel plans={live.plans} />
        </DockSlot>
        <DockSlot id="prompt">
        <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
            <PromptQueue queue={queue} onRemove={removeQueued} onClear={clearQueue} />
            <Composer
              onSend={handleSend}
              onCancel={handleCancel}
              onStopBackground={handleStopBackground}
              busy={busy}
              commands={commands}
              shibaDesign={shibaDesign}
              cwd={cwd}
              sessionId={sessionId}
              onEnsureSession={() => (sessionId ? Promise.resolve(sessionId) : openSessionForTab())}
              draftKey={`shibacode.draft:${tab.sessionPath?.split(/[\\/]/).pop()?.replace(/\.json$/, "") ?? sessionId ?? cwd}`}
              recording={recording}
              interim={live.voiceInterim}
              onVoiceStart={handleVoiceStart}
              onVoiceStop={handleVoiceStop}
              onVoiceCancel={handleVoiceCancel}
              handsFree={handsFree}
              onHandsFreeToggle={handleHandsFreeToggle}
              injectedText={
                historyInject ??
                (live.voiceResult && !live.voiceResult.submit
                  ? { text: live.voiceResult.text, tick: live.voiceResultTick }
                  : undefined)
              }
              onShowFileBrowser={() => setShowFileBrowser(true)}
              onOpenHistory={() => setShowHistory(true)}
              showModeMenu={showModeMenu}
              setShowModeMenu={setShowModeMenu}
              planMode={live.planMode}
              autoApproveMode={live.autoApproveMode}
              agentMode={shownAgentMode}
              onSelectMode={(mode) => {
                // A fresh chat has no session until the first message; open one
                // instead of no-oping, like runSlash and the hands-free toggle.
                // On a failed backend call, roll the UI back and report it —
                // leaving the pill flipped would tell the user they're in a mode they aren't.
                const before = {
                  plan: live.planMode,
                  autoApprove: live.autoApproveMode,
                  agent: shownAgentMode,
                };
                const target = {
                  plan: mode === "plan",
                  autoApprove: mode === "auto_approve",
                  agent: mode === "agent",
                };

                const pick = ++modePick.current;
                // One pick at a time: overlapping ones could end on the older mode.
                modeQueue.current = modeQueue.current.then(async () => {
                  let sid = boundSession.current;
                  try {
                    if (!sid) {
                      sid = await openSessionForTab();
                      if (!sid) {
                        setCmdOutputs((p) => [
                          ...p,
                          { text: "a session is still opening — try the mode again in a moment", level: "info" },
                        ]);
                        return;
                      }
                      boundSession.current = sid;
                    }
                    // Optimistic paint, but only once there's a session to carry
                    // the change — a pill flipped over no agent is what this guards against.
                    live.setPlanMode(target.plan);
                    live.setAutoApproveMode(target.autoApprove);
                    setAgentMode(target.agent);
                    // Absolute, never a diff or a toggle: the pills can be behind the agent
                    // (a change still queued mid-turn, a session that was already
                    // running). Stricter changes first, so a failure half way never
                    // leaves a looser mix than either mode.
                    const id = sid;
                    const steps: [boolean, () => Promise<unknown>][] = [
                      [target.plan, () => setPlanMode(id, target.plan)],
                      [!target.autoApprove, () => setAutoApproveMode(id, target.autoApprove)],
                      [!target.agent, () => setAgentModeCommand(id, target.agent)],
                    ];
                    for (const stricter of [true, false]) {
                      for (const [strict, run] of steps) if (strict === stricter && pick === modePick.current) await run();
                    }
                  } catch (err) {
                    // Some setters may have landed: show what the backend reports.
                    const real = sid ? await attachSession(null, sid).catch(() => null) : null;
                    live.setPlanMode(before.plan);
                    live.setAutoApproveMode(before.autoApprove);
                    setAgentMode(before.agent);
                    if (real) live.restoreModes(real);
                    setCmdOutputs((p) => [
                      ...p,
                      {
                        text: `could not switch mode: ${fmtInvokeError(err)} — check the mode shown before you go on`,
                        level: "error",
                      },
                    ]);
                  }
                });
              }}
              sandboxMode={live.sandboxMode}
              sandboxEffective={live.sandboxEffective}
              sandboxPermissions={live.sandboxPermissions}
              onSetSandbox={(target) => {
                // Same discipline as the mode selector: optimistic paint,
                // rolled back and reported on failure. The menu row knows what
                // it shows, so this takes the target rather than inverting a
                // mirror that a concurrent change could have moved.
                let before = live.sandboxMode;
                let available = live.sandboxAvailable;
                void withSandboxSession(async (sid, st) => {
                  if (st) {
                    before = st.enabled;
                    available = st.available;
                  }
                  // Host capability is already known, so this paints exact — no
                  // amber "not enforced" flash before it's corrected to green.
                  live.setSandboxMode(target, available);
                  await setSandboxMode(sid, target);
                }).catch((err) => {
                  live.setSandboxMode(before, available);
                  setCmdOutputs((p) => [
                    ...p,
                    {
                      text: `could not change sandbox mode: ${fmtInvokeError(err)} — the previous setting is still active`,
                      level: "error",
                    },
                  ]);
                });
              }}
              onSetSandboxPermissions={(next) => {
                const before = live.sandboxPermissions;
                void withSandboxSession(async (sid) => {
                  live.setSandboxPermissions(next);
                  await setSandboxPermissions(sid, next);
                }).catch((err) => {
                  live.setSandboxPermissions(before);
                  setCmdOutputs((p) => [
                    ...p,
                    {
                      text: `could not change sandbox permissions: ${fmtInvokeError(err)} — the previous permissions are still active`,
                      level: "error",
                    },
                  ]);
                });
              }}
              pendingFilePaths={pendingFilePaths}
              pendingAtInsertPaths={pendingAtInsertPaths}
            />
        </div>
        </DockSlot>
        <BackgroundJobsPanel sessionId={sessionId} />

            <StatusBar
              live={live}
              cwd={cwd}
              sessionPath={sessionPath}
              serverUrl={provider?.server_url ?? null}
              model={provider?.model ?? null}
              agentMode={shownAgentMode}
              recording={recording}
              reloadTick={reloadTick}
              statusRefreshTick={statusRefreshTick}
              onVoiceClick={recording ? handleVoiceStop : handleVoiceStart}
              onProviderClick={() => { setProviderInitialUrl(undefined); setShowProvider(true); }}
              onModelClick={() => { setProviderInitialUrl(undefined); setShowProvider(true); }}
              onGoalsClick={() => setShowGoals(true)}
              onCostClick={setCostView}
              onTurnsClick={() => setShowTurns(true)}
              onBranchesClick={() => setShowBranches(true)}
              onLspClick={() => setShowLsp(true)}
              onModeClick={() => setShowModeMenu((p) => !p)}
              onContextClick={() => setShowCompactProvider(true)}
            />
      </DockFrame>

      {showProvider && (
        <ProviderPanel
          sessionId={sessionId}
          cwd={cwd}
          initialUrl={providerInitialUrl}
          onApplied={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
            refreshProvider();
          }}
          onClose={() => setShowProvider(false)}
        />
      )}

      {showSubagentProvider && (
        <ProviderPanel
          sessionId={sessionId}
          cwd={cwd}
          scope="subagent"
          onApplied={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setShowSubagentProvider(false)}
        />
      )}

      {showFallbackProvider && (
        <ProviderPanel
          sessionId={sessionId}
          cwd={cwd}
          scope="fallback"
          onApplied={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setShowFallbackProvider(false)}
        />
      )}

      {showSecondaryFallbackProvider && (
        <ProviderPanel
          sessionId={sessionId}
          cwd={cwd}
          scope="secondary_fallback"
          onApplied={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setShowSecondaryFallbackProvider(false)}
        />
      )}

      {showVisionProxyProvider && (
        <ProviderPanel
          sessionId={sessionId}
          cwd={cwd}
          scope="vision_proxy"
          onApplied={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setShowVisionProxyProvider(false)}
        />
      )}

      {showCompactProvider && (
        <ProviderPanel
          sessionId={sessionId}
          cwd={cwd}
          scope="compact"
          onApplied={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setShowCompactProvider(false)}
        />
      )}

      {showParallel && (
        <ParallelPanel
          sessionId={sessionId}
          cwd={cwd}
          onApplied={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setShowParallel(false)}
        />
      )}

      {showGoals && <GoalPanel onClose={() => setShowGoals(false)} />}

      {showExtensions && <ExtensionsPanel cwd={cwd} onClose={() => setShowExtensions(false)} />}

      {showOnboarding && (
        <OnboardingPanel
          sessionId={sessionId}
          cwd={cwd}
          onApplied={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
            refreshProvider();
          }}
          onClose={() => setShowOnboarding(false)}
        />
      )}

      {showBranches && sessionPath && (
        <BranchPanel
          sessionId={sessionId}
          path={sessionPath}
          busy={busy}
          onSwitched={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
            // Arm the history reload only when a switch actually applied; an
            // `info` outcome (no live session) changed nothing to reload.
            if (o.level === "success") pendingBranchReload.current = true;
          }}
          onClose={() => setShowBranches(false)}
        />
      )}

      {review && (
        <ReviewPanel
          review={review}
          cwd={cwd}
          onDone={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setReview(null)}
          // Routed through the same `runSlash` the palette uses, so the GUI's
          // undo is literally the TUI's `/undo` — one dispatch, one behaviour,
          // and the `undo_done` notice lands in the transcript either way.
          onUndo={() => runSlash("/undo")}
        />
      )}

      {showMcp && (
        <McpPanel
          sessionId={sessionId}
          busy={busy}
          mcpStatus={live.mcpStatus}
          onToggled={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
            // No reload: a toggle isn't a history change; a live session streams its own ack.
          }}
          onClose={() => setShowMcp(false)}
        />
      )}

      {showTools && (
        <ToolsModal
          cwd={cwd}
          sessionId={sessionId}
          onOutcome={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setShowTools(false)}
        />
      )}

      {showLsp && (
        <LspPanel
          onClose={() => setShowLsp(false)}
        />
      )}

      {showTimeLimit && (
        <TimeLimitModal
          cwd={cwd}
          sessionId={sessionId}
          onOutcome={(o) => {
            if (o.text) setCmdOutputs((p) => [...p, { text: o.text!, level: o.level }]);
          }}
          onClose={() => setShowTimeLimit(false)}
        />
      )}

      {showHistory && (
        <HistorySearchModal
          cwd={cwd}
          onSelect={(text) => {
            setShowHistory(false);
            setHistoryInject({ text, tick: Date.now() });
          }}
          onClose={() => setShowHistory(false)}
        />
      )}

      {showFileBrowser && (
        <FileBrowserPanel
          cwd={cwd}
          onSelect={(paths) => {
            if (paths.length > 0) {
              const relativePaths = paths.map((p) => pathRelative(cwd, p));
              setPendingAtInsertPaths(relativePaths);
            }
            setShowFileBrowser(false);
          }}
          onClose={() => setShowFileBrowser(false)}
        />
      )}

      {live.pendingApproval && sessionId && (
        <ApprovalModal
          // A new request is a new dialog: remounting re-runs the focus logic,
          // so a button focused for one prompt is never live on the next.
          key={live.pendingApproval.request_id ?? "pending"}
          req={live.pendingApproval}
          cwd={cwd}
          decideError={approveError}
          agentMode={shownAgentMode}
          autoApproveMode={live.autoApproveMode}
          onEnableMode={(mode) => {
            const sid = sessionId;
            const rid = live.pendingApproval?.request_id ?? null;
            // Mode first, decision second. The turn is parked on the approval
            // channel, so the flag has to be in force before the answer lands —
            // otherwise the next call in this same turn prompts again, which is
            // the whole thing this switch exists to end. The backend writes the
            // shared mode cells synchronously, so awaiting is enough.
            const applied =
              mode === "agent"
                ? setAgentModeCommand(sid, true).then((v) => setAgentMode(v))
                : setAutoApproveMode(sid, true).then((v) => live.setAutoApproveMode(v));
            void applied
              .then(() => approveTool(sid, "approve", null, null, rid))
              .then(() => live.clearApproval(rid ?? undefined))
              .catch((err) => {
                console.error("approve_tool failed:", err);
                setApproveError(String(err?.message ?? err));
              });
          }}
          onDecide={(decision, edited, hunks) => {
            // `edited ?? null`: the generated bridge takes `string | null`,
            // and the modal reports "not edited" as `undefined`.
            // Only clear the modal on success; a rejected
            // decision leaves the turn parked, so keep it open with the error.
            // The answer names its request: the host refuses it if another
            // prompt has replaced this one, so it can never answer that one.
            const rid = live.pendingApproval?.request_id ?? null;
            approveTool(sessionId, decision, edited ?? null, hunks ?? null, rid)
              .then(() => live.clearApproval(rid ?? undefined))
              .catch((err) => {
                const msg = String(err?.message ?? err);
                console.error("approve_tool failed:", err);
                // A stale request is gone for good: close its dialog.
                if (/no longer pending/i.test(msg)) { live.clearApproval(rid ?? undefined); return; }
                setApproveError(msg);
              });
          }}
        />
      )}

      {showTrustedDirs && (
        <TrustedDirsModal cwd={cwd} onClose={() => setShowTrustedDirs(false)} />
      )}

      {showPermissionRules && (
        <PermissionRulesModal cwd={cwd} onClose={() => setShowPermissionRules(false)} />
      )}

      {showErrors && (
        <ErrorsModal sessionId={sessionId} onClose={() => setShowErrors(false)} />
      )}

      {showTurns && (
        <TurnsModal turnHistory={live.turnHistory} onClose={() => setShowTurns(false)} />
      )}

      {costView && (
        <Suspense fallback={null}>
          <CostPanel
            serverUrl={provider?.server_url ?? ""}
            model={provider?.model ?? ""}
            cwd={cwd}
            sessionId={sessionId}
            initialView={costView}
            onClose={() => setCostView(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
