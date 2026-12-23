import { createPortal } from "react-dom";
import { ToolbarButton, TOOLBAR_CSS, useToolbarColors } from "./ToolbarButton";
import {
  AlertIcon,
  BoltIcon,
  BotIcon,
  BracketsIcon,
  ChartIcon,
  ChipIcon,
  ClockIcon,
  CoinIcon,
  CompressIcon,
  EyeIcon,
  ForkIcon,
  PlugIcon,
  RepeatIcon,
  ReturnIcon,
  ScalesIcon,
  ShieldIcon,
  SpeakIcon,
  VolumeIcon,
  WrenchIcon,
} from "./toolbarIcons";
import type { RangeView } from "../CostPanel";

type HoverHandlers = { onMouseEnter: () => void; onMouseLeave: () => void };

// A hairline between two groups of related buttons.
function Sep() {
  return <span className="sc-tbsep" aria-hidden="true" />;
}

export function ConversationToolbar({
  cwd,
  soundPopupRef,
  soundBtnRef,
  soundPopupPortalRef,
  showSoundPopup,
  setShowSoundPopup,
  popupPos,
  soundEnabled,
  volume,
  setEnabledFromVolume,
  soundHov,
  soundHovH,
  speakEnabled,
  setSpeakEnabled,
  speakHov,
  speakHovH,
  setShowMcp,
  mcpHov,
  mcpHovH,
  setShowTools,
  toolsHov,
  toolsHovH,
  sessionPath,
  setShowBranches,
  branchHov,
  branchHovH,
  setProviderInitialUrl,
  setShowProvider,
  settingsHov,
  settingsHovH,
  setShowSubagentProvider,
  subagentHov,
  subagentHovH,
  setShowFallbackProvider,
  fallbackHov,
  fallbackHovH,
  setShowSecondaryFallbackProvider,
  secondaryFallbackHov,
  secondaryFallbackHovH,
  setShowVisionProxyProvider,
  visionProxyHov,
  visionProxyHovH,
  setShowCompactProvider,
  compactHov,
  compactHovH,
  setShowParallel,
  parallelHov,
  parallelHovH,
  setShowLsp,
  lspHov,
  lspHovH,
  setShowTimeLimit,
  timeLimitHov,
  timeLimitHovH,
  setShowTrustedDirs,
  trustedDirsHov,
  trustedDirsHovH,
  setShowPermissionRules,
  permRulesHov,
  permRulesHovH,
  setShowTurns,
  turnsHov,
  turnsHovH,
  setCostView,
  costHov,
  costHovH,
  setShowErrors,
  errorsHov,
  errorsHovH,
}: {
  cwd: string;
  soundPopupRef: React.RefObject<HTMLDivElement>;
  soundBtnRef: React.RefObject<HTMLButtonElement>;
  soundPopupPortalRef: React.RefObject<HTMLDivElement>;
  showSoundPopup: boolean;
  setShowSoundPopup: React.Dispatch<React.SetStateAction<boolean>>;
  popupPos: { top: number; right: number } | null;
  soundEnabled: boolean;
  volume: number;
  setEnabledFromVolume: (v: number) => void;
  soundHov: boolean;
  soundHovH: HoverHandlers;
  speakEnabled: boolean;
  setSpeakEnabled: (cwd: string, enabled: boolean) => Promise<void>;
  speakHov: boolean;
  speakHovH: HoverHandlers;
  setShowMcp: (v: boolean) => void;
  mcpHov: boolean;
  mcpHovH: HoverHandlers;
  setShowTools: (v: boolean) => void;
  toolsHov: boolean;
  toolsHovH: HoverHandlers;
  sessionPath?: string;
  setShowBranches: (v: boolean) => void;
  branchHov: boolean;
  branchHovH: HoverHandlers;
  setProviderInitialUrl: (v: string | undefined) => void;
  setShowProvider: (v: boolean) => void;
  settingsHov: boolean;
  settingsHovH: HoverHandlers;
  setShowSubagentProvider: (v: boolean) => void;
  subagentHov: boolean;
  subagentHovH: HoverHandlers;
  setShowFallbackProvider: (v: boolean) => void;
  fallbackHov: boolean;
  fallbackHovH: HoverHandlers;
  setShowSecondaryFallbackProvider: (v: boolean) => void;
  secondaryFallbackHov: boolean;
  secondaryFallbackHovH: HoverHandlers;
  setShowVisionProxyProvider: (v: boolean) => void;
  visionProxyHov: boolean;
  visionProxyHovH: HoverHandlers;
  setShowCompactProvider: (v: boolean) => void;
  compactHov: boolean;
  compactHovH: HoverHandlers;
  setShowParallel: (v: boolean) => void;
  parallelHov: boolean;
  parallelHovH: HoverHandlers;
  setShowLsp: (v: boolean) => void;
  lspHov: boolean;
  lspHovH: HoverHandlers;
  showTimeLimit: boolean;
  setShowTimeLimit: (v: boolean) => void;
  timeLimitHov: boolean;
  timeLimitHovH: HoverHandlers;
  setShowTrustedDirs: (v: boolean) => void;
  trustedDirsHov: boolean;
  trustedDirsHovH: HoverHandlers;
  setShowPermissionRules: (v: boolean) => void;
  permRulesHov: boolean;
  permRulesHovH: HoverHandlers;
  setShowTurns: (v: boolean) => void;
  turnsHov: boolean;
  turnsHovH: HoverHandlers;
  setCostView: (v: RangeView) => void;
  costHov: boolean;
  costHovH: HoverHandlers;
  setShowErrors: (v: boolean) => void;
  errorsHov: boolean;
  errorsHovH: HoverHandlers;
}) {
  const colors = useToolbarColors();
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "4px 10px",
        borderBottom: "1px solid var(--chrome-border)",
        background: "var(--chrome-bg-bar)",
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: TOOLBAR_CSS }} />
      <span
        style={{
          fontFamily: "var(--ui-mono)",
          fontSize: 11,
          color: "var(--ui-text-dim)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {cwd}
      </span>
      <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
        {/* Audio */}
        <div ref={soundPopupRef} style={{ position: "relative", display: "flex" }}>
          <ToolbarButton
            ref={soundBtnRef}
            title={soundEnabled ? `Volume: ${volume}%` : "Muted"}
            colorKey={soundEnabled ? "sound" : "off"}
            colors={colors}
            hovered={soundHov}
            hoverHandlers={soundHovH}
            onClick={() => setShowSoundPopup((p) => !p)}
          >
            <VolumeIcon on={soundEnabled} />
          </ToolbarButton>
          {showSoundPopup && popupPos && createPortal(
            <div
              ref={soundPopupPortalRef}
              style={{
                position: "fixed",
                top: popupPos.top,
                right: popupPos.right,
                background: "var(--ui-surface)",
                border: "1px solid var(--chrome-border)",
                borderRadius: 6,
                padding: "8px 12px",
                boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
                zIndex: 9999,
                minWidth: 160,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: 11,
                  color: "var(--ui-text-secondary)",
                  marginBottom: 4,
                }}
              >
                <span>Volume</span>
                <span>{volume}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={volume}
                onChange={(e) => setEnabledFromVolume(Number(e.target.value))}
                style={{ width: "100%", cursor: "pointer", accentColor: "var(--ui-accent-primary)" }}
                aria-label="Sound volume"
              />
            </div>,
            document.body
          )}
        </div>
        <ToolbarButton
          title={speakEnabled ? "Speak responses on" : "Speak responses off"}
          colorKey={speakEnabled ? "speak" : "off"}
          colors={colors}
          hovered={speakHov}
          hoverHandlers={speakHovH}
          onClick={() => setSpeakEnabled(cwd, !speakEnabled)}
        >
          <SpeakIcon on={speakEnabled} />
        </ToolbarButton>

        <Sep />
        {/* Capabilities */}
        <ToolbarButton
          title="MCP servers"
          colorKey="mcp"
          colors={colors}
          hovered={mcpHov}
          hoverHandlers={mcpHovH}
          onClick={() => setShowMcp(true)}
        >
          <PlugIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Built-in tools"
          colorKey="tools"
          colors={colors}
          hovered={toolsHov}
          hoverHandlers={toolsHovH}
          onClick={() => setShowTools(true)}
        >
          <WrenchIcon />
        </ToolbarButton>

        {sessionPath && (
          <>
            <Sep />
            <ToolbarButton
              title="Branches"
              colorKey="branches"
              colors={colors}
              hovered={branchHov}
              hoverHandlers={branchHovH}
              onClick={() => setShowBranches(true)}
            >
              <ForkIcon />
            </ToolbarButton>
          </>
        )}

        <Sep />
        {/* Models and providers */}
        <ToolbarButton
          title="Model & provider"
          colorKey="provider"
          colors={colors}
          hovered={settingsHov}
          hoverHandlers={settingsHovH}
          onClick={() => { setProviderInitialUrl(undefined); setShowProvider(true); }}
        >
          <ChipIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Subagent model"
          colorKey="subagent"
          colors={colors}
          hovered={subagentHov}
          hoverHandlers={subagentHovH}
          onClick={() => setShowSubagentProvider(true)}
        >
          <BotIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Fallback model"
          colorKey="fallback"
          colors={colors}
          hovered={fallbackHov}
          hoverHandlers={fallbackHovH}
          onClick={() => setShowFallbackProvider(true)}
        >
          <ReturnIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Secondary fallback model"
          colorKey="secondaryFallback"
          colors={colors}
          hovered={secondaryFallbackHov}
          hoverHandlers={secondaryFallbackHovH}
          onClick={() => setShowSecondaryFallbackProvider(true)}
        >
          <RepeatIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Vision proxy model (describes pasted images for a text-only model)"
          colorKey="vision"
          colors={colors}
          hovered={visionProxyHov}
          hoverHandlers={visionProxyHovH}
          onClick={() => setShowVisionProxyProvider(true)}
        >
          <EyeIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Compaction model (used by /compact and autocompact — a cheaper model is fine for summarization)"
          colorKey="compaction"
          colors={colors}
          hovered={compactHov}
          hoverHandlers={compactHovH}
          onClick={() => setShowCompactProvider(true)}
        >
          <CompressIcon />
        </ToolbarButton>

        <Sep />
        {/* Execution */}
        <ToolbarButton
          title="Parallel settings"
          colorKey="parallel"
          colors={colors}
          hovered={parallelHov}
          hoverHandlers={parallelHovH}
          onClick={() => setShowParallel(true)}
        >
          <BoltIcon />
        </ToolbarButton>
        <ToolbarButton
          title="LSP configuration"
          colorKey="lsp"
          colors={colors}
          hovered={lspHov}
          hoverHandlers={lspHovH}
          onClick={() => setShowLsp(true)}
        >
          <BracketsIcon />
        </ToolbarButton>

        <Sep />
        {/* Guardrails */}
        <ToolbarButton
          title="Time limit"
          colorKey="timeLimit"
          colors={colors}
          hovered={timeLimitHov}
          hoverHandlers={timeLimitHovH}
          onClick={() => setShowTimeLimit(true)}
        >
          <ClockIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Trusted directories"
          colorKey="trustedDirs"
          colors={colors}
          hovered={trustedDirsHov}
          hoverHandlers={trustedDirsHovH}
          onClick={() => setShowTrustedDirs(true)}
        >
          <ShieldIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Permission rules (bash and file allow/deny)"
          colorKey="permRules"
          colors={colors}
          hovered={permRulesHov}
          hoverHandlers={permRulesHovH}
          onClick={() => setShowPermissionRules(true)}
        >
          <ScalesIcon />
        </ToolbarButton>

        <Sep />
        {/* Session insight */}
        <ToolbarButton
          title="Turn history"
          colorKey="turns"
          colors={colors}
          hovered={turnsHov}
          hoverHandlers={turnsHovH}
          onClick={() => setShowTurns(true)}
        >
          <ChartIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Cost breakdown"
          colorKey="cost"
          colors={colors}
          hovered={costHov}
          hoverHandlers={costHovH}
          onClick={() => setCostView("session")}
        >
          <CoinIcon />
        </ToolbarButton>
        <ToolbarButton
          title="Session errors"
          colorKey="errors"
          colors={colors}
          hovered={errorsHov}
          hoverHandlers={errorsHovH}
          onClick={() => setShowErrors(true)}
        >
          <AlertIcon />
        </ToolbarButton>
      </div>
    </div>
  );
}
