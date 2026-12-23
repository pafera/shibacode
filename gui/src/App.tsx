import { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/shallow";
import { getSidebarWidth, saveSidebarWidth } from "./bridge/commands";
import Sidebar from "./components/Sidebar";
import Overview from "./components/Overview";
import ContentArea from "./components/ContentArea";
import { BrowserPane, useBrowserPaneEvents } from "./components/BrowserPane";
import { DockFrame, DockSlot } from "./components/DockFrame";
import { DockBar, DockDropZones } from "./components/DockControls";
import { useUiStore } from "./stores/ui";
import { useDomainStore } from "./stores/domain";
import { useThemeStore } from "./stores/theme";
import { useSettingsStore } from "./stores/settings";
import { applyAppearanceTheme } from "./theme/uiTheme";
import { useTerminalShortcut } from "./hooks/useTerminalShortcut";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { useDesktopNotifications } from "./hooks/useDesktopNotifications";
import { useHangWatch } from "./hooks/useHangWatch";
import { checkWebviewAudio } from "./lib/sound";
import { useSoundStore } from "./stores/sound";
import { installDocumentCopyOnSelect } from "./lib/copyOnSelect";
import { hostOS } from "./lib/platform";
import {
  clampSidebarWidth,
  computePeekWidth,
  percentToPx,
  pxToPercent,
  SIDEBAR_DEFAULT,
} from "./lib/sidebar";

const HANDLE_WIDTH = 4;
const PERSIST_DEBOUNCE_MS = 300;
const PEEK_HIDE_DELAY_MS = 300;

export function App() {
  useTerminalShortcut();
  useKeyboardShortcuts();
  useDesktopNotifications();
  const hangReport = useHangWatch();
  const [hangDismissed, setHangDismissed] = useState(false);
  const audioProblem = useSoundStore((s) => s.audioProblem);
  const [audioDismissed, setAudioDismissed] = useState(false);

  const { tabs, activeTabId, overviewActive, browserTabs } = useUiStore(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      overviewActive: s.overviewActive,
      browserTabs: s.browserTabs,
    })),
  );
  useBrowserPaneEvents();

  const browserPanes = tabs.filter((t) => browserTabs[t.id]);
  const activeHasBrowser = activeTabId !== null && !!browserTabs[activeTabId];

  const appearance = useThemeStore((s) => s.appearance);
  useEffect(() => {
    useDomainStore.getState().loadRecentSessions(20);
  }, []);
  useEffect(() => {
    useThemeStore.getState().loadFromBackend();
  }, []);
  useEffect(() => {
    applyAppearanceTheme(appearance);
  }, [appearance]);

  useEffect(() => {
    useSettingsStore.getState().loadFromBackend();
  }, []);
  // Warm the audio probe so a first-run GStreamer registry scan is not paid
  // by the first cue; the notice itself only appears once a cue is skipped.
  useEffect(() => {
    void checkWebviewAudio();
  }, []);

  // Copy-on-select outside the terminal panes; `enabled` is read at selection
  // time, so the toggle needs no remount and this installs once.
  useEffect(
    () =>
      installDocumentCopyOnSelect(document, {
        enabled: () => useSettingsStore.getState().copyOnSelect,
      }),
    [],
  );

  // Zoom via CSS transform:scale() on a wrapper sized down by the inverse
  // factor, so scaled up it exactly fills the viewport with no overflow.
  const uiScalePercent = useSettingsStore((s) => s.uiScalePercent);
  const zoomRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = zoomRef.current;
    if (!el) return;
    const factor = uiScalePercent / 100;
    // Any `vh`/`vw` under the wrapper is scaled twice; lib/viewportUnits.ts
    // divides by this so a fraction of the visible viewport stays that.
    document.documentElement.style.setProperty("--ui-scale", String(factor));
    if (factor === 1) {
      // Re-assert rather than clear: React's virtual model still reads
      // "100vh" and won't re-apply it, so blanking would collapse the wrapper.
      el.style.transform = "none";
      el.style.width = "100vw";
      el.style.height = "100vh";
    } else {
      el.style.transform = `scale(${factor})`;
      el.style.transformOrigin = "top left";
      el.style.width = `${100 / factor}vw`;
      el.style.height = `${100 / factor}vh`;
    }
  }, [uiScalePercent]);

  const uiFont = useSettingsStore((s) => s.uiFont);
  const terminalFont = useSettingsStore((s) => s.terminalFont);
  const uiFontSize = useSettingsStore((s) => s.uiFontSize);
  const terminalFontSize = useSettingsStore((s) => s.terminalFontSize);
  useEffect(() => {
    if (uiFont) {
      document.documentElement.style.setProperty("--ui-font", uiFont);
    } else {
      document.documentElement.style.removeProperty("--ui-font");
    }
    // Nothing else reads var(--ui-font), so on Windows the page falls back to
    // the browser default font and the UI-font setting does nothing. Set the
    // root font on Windows only.
    if (hostOS() === "windows") {
      document.documentElement.style.fontFamily =
        'var(--ui-font, system-ui, "Segoe UI Variable Text", "Segoe UI", sans-serif)';
    }
    if (terminalFont) {
      document.documentElement.style.setProperty("--terminal-font", terminalFont);
    } else {
      document.documentElement.style.removeProperty("--terminal-font");
    }
    if (uiFontSize !== 13) {
      document.documentElement.style.setProperty("--ui-font-size", `${uiFontSize}px`);
    } else {
      document.documentElement.style.removeProperty("--ui-font-size");
    }
    if (terminalFontSize !== 13) {
      document.documentElement.style.setProperty("--terminal-font-size", `${terminalFontSize}px`);
    } else {
      document.documentElement.style.removeProperty("--terminal-font-size");
    }
  }, [uiFont, terminalFont, uiFontSize, terminalFontSize]);

  // Sidebar resize + autohide state. sidebarWidth === 0 means collapsed;
  // hovering the drag handle reveals a "peek" overlay.
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT);
  const [lastOpenWidth, setLastOpenWidth] = useState(SIDEBAR_DEFAULT);
  const [isDragging, setIsDragging] = useState(false);
  const [isPeeking, setIsPeeking] = useState(false);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
  const persistTimerRef = useRef<number | null>(null);
  const peekTimerRef = useRef<number | null>(null);

  // Hydrate persisted width (% of window width); keep default on error.
  useEffect(() => {
    getSidebarWidth()
      .then((percent) => {
        if (percent == null) return;
        const px = percentToPx(percent, window.innerWidth);
        setSidebarWidth(px);
        if (px > 0) setLastOpenWidth(px);
      })
      .catch((err) => console.error("get_sidebar_width failed:", err));
  }, []);

  // Track window width for peek/percent conversions; the stored px width
  // itself deliberately does not reflow on resize (matches shibaterm).
  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Drag-to-resize: live-tracks the cursor; persistence is debounced so a
  // drag doesn't write per pixel.
  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: MouseEvent) => {
      const w = clampSidebarWidth(e.clientX / (useSettingsStore.getState().uiScalePercent / 100));
      setSidebarWidth(w);
      if (w > 0) setLastOpenWidth(w);
      if (persistTimerRef.current !== null) clearTimeout(persistTimerRef.current);
      persistTimerRef.current = window.setTimeout(() => {
        persistTimerRef.current = null;
        const percent = pxToPercent(w, window.innerWidth);
        saveSidebarWidth(percent).catch((err) =>
          console.error("save_sidebar_width failed:", err),
        );
      }, PERSIST_DEBOUNCE_MS);
    };
    const onUp = () => setIsDragging(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isDragging]);

  useEffect(
    () => () => {
      if (persistTimerRef.current !== null) clearTimeout(persistTimerRef.current);
      if (peekTimerRef.current !== null) clearTimeout(peekTimerRef.current);
    },
    [],
  );

  const peeking = sidebarWidth === 0 && isPeeking;
  const peekWidth = computePeekWidth(lastOpenWidth, windowWidth);

  const startPeek = () => {
    if (sidebarWidth !== 0) return;
    if (peekTimerRef.current !== null) {
      clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
    setIsPeeking(true);
  };

  // Grace delay so brushing past the edge doesn't flicker the peek overlay.
  const schedulePeekEnd = () => {
    if (peekTimerRef.current !== null) return;
    peekTimerRef.current = window.setTimeout(() => {
      setIsPeeking(false);
      peekTimerRef.current = null;
    }, PEEK_HIDE_DELAY_MS);
  };

  const handleMouseDown = () => {
    // Grabbing the handle while peeking commits the peek width, then drags.
    if (peeking) {
      setSidebarWidth(peekWidth);
      if (peekWidth > 0) setLastOpenWidth(peekWidth);
      setIsPeeking(false);
    }
    setIsDragging(true);
  };

  const sidebarWrapperStyle = peeking
    ? ({
        position: "absolute" as const,
        left: 0,
        top: 0,
        bottom: 0,
        width: peekWidth,
        zIndex: 10,
      })
    : { flexShrink: 0 };

  const handleStyle = peeking
    ? ({
        position: "absolute" as const,
        left: peekWidth,
        top: 0,
        bottom: 0,
        width: HANDLE_WIDTH,
        cursor: "col-resize" as const,
        background: "var(--ui-control-surface)",
        zIndex: 11,
      })
    : {
        width: HANDLE_WIDTH,
        cursor: "col-resize" as const,
        background: "var(--ui-control-surface)",
        flexShrink: 0,
      };

  return (
    <div
      style={{
        height: "100vh",
        overflow: "hidden",
      }}
    >
      {((hangReport && !hangDismissed) || (audioProblem && !audioDismissed)) && (
        <div
          style={{
            position: "absolute",
            top: 8,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 100,
            maxWidth: "min(720px, 90vw)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          {hangReport && !hangDismissed && (
            <Notice text={hangReport} onDismiss={() => setHangDismissed(true)} />
          )}
          {audioProblem && !audioDismissed && (
            <Notice text={audioProblem} onDismiss={() => setAudioDismissed(true)} />
          )}
        </div>
      )}
      {/* Zoom wrapper: sized down by inverse factor so scale(factor) fills 100vh */}
      <div
        ref={zoomRef}
        data-ui-root=""
        style={{
          display: "flex",
          height: "100vh",
          background: "var(--chrome-bg-main)",
          position: "relative",
          transformOrigin: "top left",
        }}
      >
        <div
          style={sidebarWrapperStyle}
          onMouseEnter={startPeek}
          onMouseLeave={schedulePeekEnd}
        >
          <Sidebar width={peeking ? peekWidth : sidebarWidth} />
        </div>
        <div
          style={handleStyle}
          onMouseEnter={startPeek}
          onMouseLeave={schedulePeekEnd}
          onMouseDown={handleMouseDown}
        />
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, position: "relative" }}>
          {/* Overlay: doesn't unmount panes underneath, so closing returns to
              the exact tab. Rendered last to stack on top. */}
          {overviewActive && <Overview />}
          {/* The browser pane docks to any window edge, like the per-tab panels.
              Every tab with the browser open keeps its pane mounted — a child
              webview cannot be re-parented, and unmounting one on a tab switch
              would throw away its page, cookies and console — but only the
              active tab's is displayed. The panel hides (box display:none, so
              the well reads as covered) when the active tab has no browser. */}
          <DockFrame hosted={["browser"]} hidden={{ browser: !activeHasBrowser }} testId="app-dock">
            <DockSlot id="browser">
              <DockBar id="browser" label="browser" />
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 0,
                  position: "relative",
                  overflow: "hidden",
                }}
              >
                {browserPanes.map((tab) => (
                  <div
                    key={tab.id}
                    style={{
                      position: "absolute",
                      inset: 0,
                      display: tab.id === activeTabId ? "block" : "none",
                    }}
                  >
                    <BrowserPane paneId={tab.id} sessionId={tab.sessionId} />
                  </div>
                ))}
              </div>
            </DockSlot>
            <ContentArea />
          </DockFrame>
        </div>
        {/* Edge drop targets while a panel is dragged (layout px, inside the
            zoom wrapper). */}
        <DockDropZones />
      </div>
    </div>
  );
}

// One dismissable status line in the top-centre notice stack.
function Notice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div
      role="status"
      style={{
        display: "flex",
        gap: 12,
        alignItems: "flex-start",
        padding: "10px 12px",
        borderRadius: 6,
        background: "var(--ui-control-surface)",
        color: "var(--chrome-fg-main)",
        border: "1px solid var(--ui-control-border, transparent)",
        fontSize: 12,
        lineHeight: 1.45,
      }}
    >
      <span>{text}</span>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={onDismiss}
        style={{
          background: "none",
          border: "none",
          color: "inherit",
          cursor: "pointer",
          fontSize: 14,
          lineHeight: 1,
          padding: 0,
        }}
      >
        x
      </button>
    </div>
  );
}
