import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { GuiCommand, SandboxPermissions } from "../types";
import { DEFAULT_SANDBOX_PERMISSIONS } from "../types";
import { ShibaHead } from "./ShibaHead";
import { PeerButton } from "./PeerButton";
import { SandboxMenu } from "./SandboxMenu";
import { Tooltip } from "./Tooltip";
import { coatFor } from "../lib/shiba";
import { useHover } from "../hooks/useHover";
import { usePromptHistoryCycle } from "../hooks/usePromptHistoryCycle";
import { useThemeStore } from "../stores/theme";
import { useUiStore } from "../stores/ui";
import { resolveUiThemeColors, readableTextColor } from "../theme/uiTheme";
import { pillPalette } from "../lib/statusFormat";
import { PromptsModal } from "./PromptsModal";
import { SecretsModal } from "./SecretsModal";
import { readDroppedImage } from "../bridge/commands";
import { classifyDroppedPaths, insertPathReferences } from "../lib/dragDropFiles";
import { quotePath } from "../lib/path";
import { beginDockDrag, DockMenuButton } from "./DockControls";
import { MenuPopover } from "./MenuPopover";
import { consumeDockDragClick } from "../lib/dockDrag";
import { isSideEdge } from "../lib/dock";
import { useDockStore } from "../stores/dock";

// Two Esc presses within this window stop background subagents (matches the TUI).
const DOUBLE_ESC_MS = 1500;

const GRID_CELL: React.CSSProperties = { display: "grid", minWidth: 0 };
const GRID_BUTTON: React.CSSProperties = {
  width: "100%",
  minWidth: 0,
  boxSizing: "border-box",
  padding: "6px 6px",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  fontFamily: "var(--ui-mono)",
  fontSize: 12,
  borderRadius: 4,
  cursor: "pointer",
};

export function Composer({
  onSend,
  onCancel,
  onStopBackground,
  busy,
  commands = [],
  shibaDesign = "c",
  recording = false,
  interim = null,
  onVoiceStart,
  onVoiceStop,
  onVoiceCancel,
  handsFree = false,
  onHandsFreeToggle,
  injectedText,
  onShowFileBrowser,
  onOpenHistory,
  cwd,
  sessionId = null,
  onEnsureSession,
  pendingFilePaths,
  pendingAtInsertPaths,
  draftKey,
  planMode = false,
  autoApproveMode = false,
  agentMode = false,
  onSelectMode,
  showModeMenu: showModeMenuProp,
  setShowModeMenu: setShowModeMenuProp,
  sandboxMode = false,
  sandboxEffective = false,
  sandboxPermissions = DEFAULT_SANDBOX_PERMISSIONS,
  onSetSandbox,
  onSetSandboxPermissions,
}: {
  onSend: (text: string, image?: string) => void;
  onCancel: () => void;
  // Double Esc: cancel the turn and stop background subagents.
  onStopBackground?: () => void;
  busy: boolean;
  commands?: GuiCommand[];
  cwd?: string;
  sessionId?: string | null;
  /** Open the tab's session if it has none yet; null while one is still opening. */
  onEnsureSession?: () => Promise<string | null>;
  // Persisted shiba coat ("a".."d" or "off"); "off" hides the head.
  shibaDesign?: string;
  recording?: boolean;
  interim?: string | null;
  onVoiceStart?: () => void;
  onVoiceStop?: () => void;
  onVoiceCancel?: () => void;
  // Wake-word mode; `handsFree` is active flag, toggle starts/stops the backend loop.
  handsFree?: boolean;
  onHandsFreeToggle?: () => void;
  // Bump `tick` to push transcribed text into the editable buffer.
  injectedText?: { text: string; tick: number };
  onShowFileBrowser?: () => void;
  onOpenHistory?: () => void;
  pendingFilePaths?: { paths: string[]; tick: number } | null;
  pendingAtInsertPaths?: string[] | null;
  /** sessionStorage key an unsent draft is parked under when the composer goes away. */
  draftKey?: string;
  planMode?: boolean;
  autoApproveMode?: boolean;
  agentMode?: boolean;
  onSelectMode?: (mode: "plan" | "normal" | "auto_approve" | "agent") => void;
  // The mode selector's open state. The pane controls it so the status bar's
  // mode pills raise this same menu; unsupplied, the composer owns it and the
  // component still stands alone.
  showModeMenu?: boolean;
  setShowModeMenu?: React.Dispatch<React.SetStateAction<boolean>>;
  // Sandbox isn't a 5th mode: the 4 modes are mutually exclusive, sandbox composes
  // with all of them (incl. agent mode's auto-approve), so it's a separate toggle.
  sandboxMode?: boolean;
  sandboxEffective?: boolean;
  /** Current capability set, painted by the 🛡 menu. */
  sandboxPermissions?: SandboxPermissions;
  /** Master on/off, from the menu's first row (never a blind invert). */
  onSetSandbox?: (enabled: boolean) => void;
  onSetSandboxPermissions?: (permissions: SandboxPermissions) => void;
}) {
  const [voiceHov, voiceHovH] = useHover();
  const [hfHov, hfHovH] = useHover();
  const [sendHov, sendHovH] = useHover();
  const [cancelHov, cancelHovH] = useHover();
  const [voiceSubmitHov, voiceSubmitHovH] = useHover();
  const [voiceCancelHov, voiceCancelHovH] = useHover();
  const [addHov, addHovH] = useHover();
  const [promptsHov, promptsHovH] = useHover();
  const [upHov, upHovH] = useHover();
  const [searchHov, searchHovH] = useHover();
  const [downHov, downHovH] = useHover();
  const [settingsHov, settingsHovH] = useHover();
  const [showPrompts, setShowPrompts] = useState(false);
  const [showSecrets, setShowSecrets] = useState(false);
  const [modeHov, modeHovH] = useHover();
  const [secretsHov, secretsHovH] = useHover();
  const [localShowModeMenu, setLocalShowModeMenu] = useState(false);
  const modeBtnRef = useRef<HTMLButtonElement>(null);
  const showModeMenu = showModeMenuProp ?? localShowModeMenu;
  const setShowModeMenu = setShowModeMenuProp ?? setLocalShowModeMenu;
  // Folds the whole row below (head, box, buttons) behind the header line.
  // Default expanded: the box is the only way to type.
  const [collapsed, setCollapsed] = useState(false);

  // A status-bar mode pill raises this menu, and a folded composer renders
  // neither the mode button nor the menu — unfold so the request lands.
  useEffect(() => {
    if (showModeMenu) setCollapsed(false);
  }, [showModeMenu]);

  const appearance = useThemeStore((s) => s.appearance);
  const colors = resolveUiThemeColors(appearance);
  const palette = pillPalette(colors);
  // On a left/right edge the prompt is a tall narrow strip: the shiba, the
  // input and the buttons stack as separate rows instead of one wide row.
  const side = isSideEdge(useDockStore((s) => s.panels.prompt.edge));
  const coat = coatFor(shibaDesign);

  const [text, setText] = useState(() => (draftKey && sessionStorage.getItem(draftKey)) || "");
  const [attached, setAttached] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [selected, setSelected] = useState(0); // highlighted slash-command row
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastEscRef = useRef(0);
  const pendingAtReplaceRef = useRef<number | null>(null);
  const promptCycle = usePromptHistoryCycle(cwd);

  // An unsent draft survives a closed tab (and a reload): saved on the way out, taken back on mount.
  const draftRef = useRef({ draftKey, text });
  draftRef.current = { draftKey, text };
  useEffect(() => {
    if (draftRef.current.draftKey) sessionStorage.removeItem(draftRef.current.draftKey);
    const save = () => {
      const d = draftRef.current;
      if (d.draftKey && d.text.trim()) sessionStorage.setItem(d.draftKey, d.text);
    };
    window.addEventListener("pagehide", save);
    return () => { window.removeEventListener("pagehide", save); save(); };
  }, []);

  useEffect(() => {
    if (!injectedText || injectedText.tick === 0) return;
    setText(injectedText.text);
    textareaRef.current?.focus();
  }, [injectedText?.tick]);

  useEffect(() => {
    if (!pendingFilePaths || pendingFilePaths.tick === 0) return;
    if (pendingAtReplaceRef.current !== null) return;
    // Quote every path: a bare name with a space in it reads as two paths.
    setText((prev) => insertPathReferences(prev, pendingFilePaths.paths.map(quotePath)));
    textareaRef.current?.focus();
  }, [pendingFilePaths?.tick]);

  // "@"-triggered file browser replaces the "@"; "+ Add" button appends.
  useEffect(() => {
    if (!pendingAtInsertPaths || pendingAtInsertPaths.length === 0) return;
    const cursorPos = pendingAtReplaceRef.current;
    pendingAtReplaceRef.current = null;

    // Quote every path: a bare name with a space in it reads as two paths.
    const paths = pendingAtInsertPaths.map(quotePath);
    const insertion = paths.length === 1
      ? ` ${paths[0]} `
      : paths.join("\n");

    if (cursorPos !== null) {
      // @-triggered: replace the "@" character at cursorPos.
      setText((prev) => {
        const before = prev.slice(0, cursorPos);
        const after = prev.slice(cursorPos + 1); // skip the "@"
        return before + insertion + after;
      });
    } else {
      // + Add button: append paths.
      setText((prev) => insertPathReferences(prev, paths));
    }
    textareaRef.current?.focus();
  }, [pendingAtInsertPaths]);

  useEffect(() => {
    if (!showModeMenu) return;
    const handler = (e: MouseEvent) => {
      // Skip clicks on the menu button itself — its onClick handles toggling.
      const target = e.target as HTMLElement;
      if (target.closest('[data-mode-menu]')) return;
      setShowModeMenu(false);
    };
    // Delay registration so the same click that opened the menu doesn't close it.
    const id = requestAnimationFrame(() => document.addEventListener('mousedown', handler));
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener('mousedown', handler);
    };
  }, [showModeMenu]);

  const showMenu = text.startsWith("/") && !text.includes(" ");
  const matches = showMenu
    ? commands.filter((c) => c.name.split(" ")[0].startsWith(text))
    : [];

  // Re-filtering resets the highlight to the top match; arrow keys move it freely.
  useEffect(() => setSelected(0), [text]);

  // Read-only commands may run mid-turn; match on the bare token so "/commit msg" resolves.
  const trimmed = text.trim();
  const bareToken = trimmed.split(" ")[0];
  const isReadOnlySlash =
    trimmed.startsWith("/") &&
    !!commands.find((c) => c.name.split(" ")[0] === bareToken)?.read_only;
  const canSend = !!trimmed || !!attached;
  // Whether send enqueues rather than dispatches — mirrors useConversationState.handleSend.
  const willQueue = busy && !isReadOnlySlash;
  // The collapsed header stands in for the box, so it repeats the draft's first
  // line — a folded composer still says what is in it.
  const draftFirstLine = text.trim().split("\n")[0];

  function pick(c: GuiCommand) {
    const bare = c.name.split(" ")[0];
    // A name with an arg hint (space, e.g. "/commit <message>") inserts the bare
    // token for the user to complete; otherwise it runs immediately.
    const takesArgs = c.name.includes(" ");
    if (!takesArgs) {
      setText("");
      onSend(bare);
      return;
    }
    setText(bare + " ");
    textareaRef.current?.focus();
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith("image/"));
    if (!item) return;
    const file = item.getAsFile();
    if (!file) return;
    // Capture as a data URL instead of the browser's (usually empty) text fallback.
    e.preventDefault();
    const reader = new FileReader();
    reader.onload = () => setAttached(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  }

  // The host's `host:drag-drop` event is the only source of real fs paths
  // (a native window delivers files as paths; a browser tab has no paths at
  // all and the shim uploads the bytes instead). The shim itself is always
  // present — in the app it is the alias in `vite.config.ts`, in tests the
  // real Tauri package, which throws outside a Tauri runtime: hence the try.
  useEffect(() => {
    let webview: ReturnType<typeof getCurrentWebview>;
    try {
      webview = getCurrentWebview();
    } catch {
      return;
    }
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    webview
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setDragOver(true);
        } else if (payload.type === "leave") {
          setDragOver(false);
        } else if (payload.type === "drop") {
          setDragOver(false);
          void handleDrop(payload.paths);
        }
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  async function handleDrop(paths: string[]) {
    // A drop lands in the box, so a folded composer has to unfold or the file
    // would vanish into a box the user cannot see.
    setCollapsed(false);
    const { images, files } = classifyDroppedPaths(paths);
    const pathRefs: string[] = [...files];
    if (images.length > 0) {
      try {
        setAttached(await readDroppedImage(images[0]));
        pathRefs.unshift(...images.slice(1));
      } catch {
        // Unreadable or too large — fall back to a path reference.
        pathRefs.unshift(...images);
      }
    }
    // Quote every path: Windows profiles often contain spaces (C:\Users\Jane Doe).
    if (pathRefs.length > 0) setText((prev) => insertPathReferences(prev, pathRefs.map(quotePath)));
    textareaRef.current?.focus();
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // "@" at word start opens the file browser; insert it ourselves and preventDefault
    // so it doesn't land in the filter input once FileBrowserPanel steals focus.
    if (e.key === "@" && onShowFileBrowser) {
      const cursor = textareaRef.current?.selectionStart ?? 0;
      const charBefore = cursor > 0 ? text[cursor - 1] : " ";
      if (charBefore === " " || charBefore === "\n" || charBefore === "\t" || cursor === 0) {
        e.preventDefault();
        pendingAtReplaceRef.current = cursor;
        setText((prev) => prev.slice(0, cursor) + "@" + prev.slice(cursor));
        onShowFileBrowser();
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "r") {
      e.preventDefault();
      onOpenHistory?.();
      return;
    }
    // Shift+Enter is the explicit submit binding, regardless of the menu.
    if (e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      submit();
      return;
    }
    if (matches.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelected((s) => (s + 1) % matches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelected((s) => (s - 1 + matches.length) % matches.length);
        return;
      }
      // Enter accepts only while the menu is open; otherwise it's a native newline.
      if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        pick(matches[Math.min(selected, matches.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setText(text + " "); // dismiss the menu without losing input
        return;
      }
    }
    if (e.key === "Escape" && onStopBackground) {
      const now = Date.now();
      if (now - lastEscRef.current < DOUBLE_ESC_MS) {
        e.preventDefault();
        lastEscRef.current = 0;
        onStopBackground();
      } else {
        lastEscRef.current = now;
      }
      return;
    }
    if (e.key === "ArrowUp" && (textareaRef.current?.selectionStart ?? 0) === 0) {
      e.preventDefault();
      const prev = promptCycle.navigateUp(text);
      if (prev !== null) {
        setText(prev);
        requestAnimationFrame(() => {
          textareaRef.current?.setSelectionRange(0, 0);
        });
      }
      return;
    }
    if (e.key === "ArrowDown" && (textareaRef.current?.selectionStart ?? 0) === 0) {
      e.preventDefault();
      const next = promptCycle.navigateDown();
      if (next !== null) {
        setText(next);
        requestAnimationFrame(() => {
          textareaRef.current?.setSelectionRange(0, 0);
        });
      }
      return;
    }
  }

  function submit() {
    if (!canSend) return;
    promptCycle.submitPrompt(trimmed);
    promptCycle.reset();
    // Slash commands never carry an image; leave the attachment intact for the next message.
    const img = trimmed.startsWith("/") ? null : attached;
    setText("");
    if (img) setAttached(null);
    // Omit the arg when absent so single-arg call sites stay unaffected.
    if (img) onSend(trimmed, img);
    else onSend(trimmed);
  }

  function handleAddFiles() {
    pendingAtReplaceRef.current = null; // clear any stale @-trigger
    onShowFileBrowser?.();
  }

  return (
    <div style={{ position: "relative" }}>
      {/* Header line — the collapse handle, and the only way back once folded.
          Same shape as the tasks/subagents panels: click or Enter/Space. */}
      <div
        role="button"
        tabIndex={0}
        aria-label="prompt area"
        aria-expanded={!collapsed}
        onMouseDown={(e) => beginDockDrag("prompt", e)}
        onClick={() => {
          if (consumeDockDragClick()) return;
          setCollapsed((c) => !c);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setCollapsed((c) => !c);
          }
        }}
        style={{
          display: "flex",
          gap: 6,
          padding: "4px 12px",
          borderTop: "1px solid var(--chrome-border)",
          background: "var(--chrome-bg-deep)",
          cursor: "pointer",
          userSelect: "none",
          color: collapsed ? "var(--ui-text-dim)" : "var(--ui-text-secondary)",
          fontFamily: "var(--ui-mono)",
          fontSize: 12,
          whiteSpace: "nowrap",
          overflow: "hidden",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {collapsed
            ? `✎ ${draftFirstLine || "Send a message…"}${attached ? " 🖼" : ""} ▸`
            : "✎ prompt ▾"}
        </span>
        <span style={{ marginLeft: "auto", display: "inline-flex" }}>
          <DockMenuButton id="prompt" />
        </span>
      </div>
      {dragOver && (
        <div
          data-testid="drop-zone-highlight"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 20,
            pointerEvents: "none",
            border: `2px dashed ${colors.accent_primary}`,
            borderRadius: 6,
            background: "var(--ui-hover-bg)",
            opacity: 0.5,
          }}
        />
      )}
      {!collapsed && matches.length > 0 && (
        <MenuPopover
          anchor={textareaRef}
          align="start"
          placement="top"
          gap={6}
          matchAnchorWidth
          style={{
            background: "var(--chrome-bg-surface)",
            border: "1px solid var(--chrome-border)",
            borderRadius: 6,
            maxHeight: 200,
            overflowY: "auto",
          }}
        >
          {matches.map((c, i) => (
            <div
              key={c.name}
              // Keep the textarea focused; onClick (not mousedown) avoids a double-fire.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setSelected(i)}
              onClick={() => pick(c)}
              style={{
                padding: "6px 10px",
                cursor: "pointer",
                fontFamily: "var(--ui-mono)",
                fontSize: 12,
                display: "flex",
                gap: 10,
                borderBottom: "1px solid var(--chrome-border)",
                background: i === selected ? "var(--ui-hover-bg)" : "transparent",
                // UX-1: `gui: false` commands still run from here — this is a
                // hint, not a gate, so they stay clickable/selectable.
                opacity: c.gui === false ? 0.6 : 1,
              }}
            >
              <span style={{ color: i === selected ? "var(--ui-hover-text)" : "var(--ui-accent-primary)", minWidth: 130 }}>{c.name}</span>
              <span style={{ color: i === selected ? "var(--ui-hover-text)" : "var(--ui-text-muted)" }}>{c.description}</span>
              {c.gui === false && (
                <span
                  title="Output is formatted for the terminal"
                  style={{
                    marginLeft: "auto",
                    color: i === selected ? "var(--ui-hover-text)" : "var(--ui-text-muted)",
                    fontSize: 10,
                    whiteSpace: "nowrap",
                  }}
                >
                  TUI only
                </span>
              )}
            </div>
          ))}
        </MenuPopover>
      )}
      {attached && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 12px",
            borderTop: "1px solid var(--chrome-border)",
            background: "var(--chrome-bg-deep)",
          }}
        >
          <img
            src={attached}
            alt="attachment preview"
            style={{ maxHeight: 64, borderRadius: 4, border: "1px solid var(--chrome-border)" }}
          />
          <Tooltip content="Remove image">
            <button
              onClick={() => setAttached(null)}
              aria-label="Remove image"
              style={{
                background: "transparent",
                color: "var(--ui-status-error)",
                border: "1px solid var(--chrome-border)",
                borderRadius: 6,
                padding: "2px 8px",
                cursor: "pointer",
                fontFamily: "var(--ui-mono)",
                fontSize: 12,
              }}
            >
              ✕
            </button>
          </Tooltip>
        </div>
      )}
      {recording && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 12px",
            borderTop: "1px solid var(--chrome-border)",
            background: "var(--chrome-bg-deep)",
          }}
        >
          <span style={{ color: "var(--ui-status-error)", fontSize: 12 }}>●</span>
          <span
            style={{
              flex: 1,
              color: "var(--ui-text-secondary)",
              fontFamily: "var(--ui-mono)",
              fontSize: 12,
              fontStyle: "italic",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {interim || "listening…"}
          </span>
          <Tooltip content="Submit voice">
            <button
              onClick={onVoiceStop}
              aria-label="submit voice"
              {...voiceSubmitHovH}
              style={{
                background: voiceSubmitHov ? "var(--ui-hover-bg)" : palette.success,
                color: voiceSubmitHov ? "var(--ui-hover-text)" : readableTextColor(palette.success),
                border: voiceSubmitHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
                borderRadius: 4,
                padding: "2px 10px",
                cursor: "pointer",
                fontFamily: "var(--ui-mono)",
                fontSize: 12,
              }}
            >
              ✓
            </button>
          </Tooltip>
          <Tooltip content="Cancel voice">
            <button
              onClick={onVoiceCancel}
              aria-label="cancel voice"
              {...voiceCancelHovH}
              style={{
                background: voiceCancelHov ? "var(--ui-hover-bg)" : palette.error,
                color: voiceCancelHov ? "var(--ui-hover-text)" : readableTextColor(palette.error),
                border: voiceCancelHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
                borderRadius: 4,
                padding: "2px 10px",
                cursor: "pointer",
                fontFamily: "var(--ui-mono)",
                fontSize: 12,
              }}
            >
              ✕
            </button>
          </Tooltip>
        </div>
      )}
      {handsFree && !recording && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 12px",
            borderTop: "1px solid var(--chrome-border)",
            background: "var(--chrome-bg-deep)",
          }}
        >
          <span style={{ color: "var(--ui-status-favorite)", fontSize: 12 }}>●</span>
          <span
            style={{
              flex: 1,
              color: "var(--ui-text-secondary)",
              fontFamily: "var(--ui-mono)",
              fontSize: 12,
              fontStyle: "italic",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {interim || "listening — say “hey shiba …”"}
          </span>
        </div>
      )}
      {!collapsed && (
      <div
        data-testid="composer-main"
        style={{
          display: "flex",
          flexDirection: side ? "column" : "row",
          gap: 8,
          padding: "8px 12px",
          borderTop: "1px solid var(--chrome-border)",
          background: "var(--chrome-bg-deep)",
          alignItems: side ? "stretch" : "flex-end",
        }}
      >
        {coat && (side ? (
          <div
            data-testid="shiba-row"
            style={{ display: "flex", width: "100%", flexShrink: 0 }}
          >
            <ShibaHead thinking={busy} design={coat} fill="width" />
          </div>
        ) : (
          <ShibaHead thinking={busy} design={coat} />
        ))}
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          rows={3}
          placeholder="Send a message… (Shift+Enter to send)"
          style={{
            flex: 1,
            alignSelf: "stretch", // match the button column's height
            background: "var(--chrome-bg-surface)",
            color: "var(--ui-text-primary)",
            border: "1px solid var(--chrome-border)",
            borderRadius: 6,
            padding: "8px 10px",
            fontFamily: "var(--ui-mono)",
            fontSize: 13,
            resize: "none",
            outline: "none",
          }}
        />
        <div
          data-testid="composer-buttons"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(82px, 100%), 1fr))",
            gridAutoRows: "minmax(28px, auto)",
            gap: 4,
            alignContent: "start",
            minWidth: 0,
            width: side ? "100%" : undefined,
            flex: side ? undefined : "0 1 280px",
          }}
        >
          <div style={{ display: "contents" }}>
            <Tooltip content="Previous prompt" style={GRID_CELL}>
              <button
                onClick={() => {
                  const prev = promptCycle.navigateUp(text);
                  if (prev !== null) {
                    setText(prev);
                    requestAnimationFrame(() => textareaRef.current?.setSelectionRange(0, 0));
                  }
                }}
                aria-label="previous prompt"
                {...upHovH}
                style={{
                  ...GRID_BUTTON,
                  background: upHov ? "var(--ui-hover-bg)" : palette.user,
                  color: upHov ? "var(--ui-hover-text)" : readableTextColor(palette.user),
                  border: upHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
                }}
              >
                ↑
              </button>
            </Tooltip>
            <Tooltip content="Next prompt" style={GRID_CELL}>
              <button
                onClick={() => {
                  const next = promptCycle.navigateDown();
                  if (next !== null) {
                    setText(next);
                    requestAnimationFrame(() => textareaRef.current?.setSelectionRange(0, 0));
                  }
                }}
                aria-label="next prompt"
                {...downHovH}
                style={{
                  ...GRID_BUTTON,
                  background: downHov ? "var(--ui-hover-bg)" : palette.assistant,
                  color: downHov ? "var(--ui-hover-text)" : readableTextColor(palette.assistant),
                  border: downHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
                }}
              >
                ↓
              </button>
            </Tooltip>
          </div>
          <div style={{ display: "contents" }}>
            <Tooltip content="Voice input" style={GRID_CELL}>
              <button
                onClick={onVoiceStart}
                disabled={busy || recording || handsFree}
                aria-label="start voice"
                {...voiceHovH}
                style={{
                  ...GRID_BUTTON,
                  background: busy || recording || handsFree
                    ? "var(--ui-control-surface)"
                    : voiceHov
                      ? "var(--ui-hover-bg)"
                      : palette.assistant,
                  color: busy || recording || handsFree
                    ? "var(--ui-text-dim)"
                    : voiceHov
                      ? "var(--ui-hover-text)"
                      : readableTextColor(palette.assistant),
                  border: voiceHov && !(busy || recording || handsFree)
                    ? "1px solid var(--ui-hover-bg)"
                    : "1px solid transparent",
                  cursor: busy || recording || handsFree ? "default" : "pointer",
                }}
              >
                🎤
              </button>
            </Tooltip>
            <Tooltip content={handsFree ? "Stop hands-free" : "Hands-free (wake word)"} style={GRID_CELL}>
              <button
                onClick={onHandsFreeToggle}
                disabled={recording}
                aria-label="toggle hands-free"
                {...hfHovH}
                style={{
                  ...GRID_BUTTON,
                  background: recording
                    ? "var(--ui-control-surface)"
                    : handsFree
                      ? palette.success
                      : hfHov
                        ? "var(--ui-hover-bg)"
                        : palette.user,
                  color: recording
                    ? "var(--ui-text-dim)"
                    : handsFree
                      ? readableTextColor(palette.success)
                      : hfHov
                        ? "var(--ui-hover-text)"
                        : readableTextColor(palette.user),
                  border: hfHov && !recording
                    ? "1px solid var(--ui-hover-bg)"
                    : "1px solid transparent",
                  cursor: recording ? "default" : "pointer",
                }}
              >
                👂
              </button>
            </Tooltip>
          </div>
          <Tooltip content="Search prompts (Ctrl+R)" style={GRID_CELL}>
            <button
              onClick={() => onOpenHistory?.()}
              aria-label="search prompts"
              {...searchHovH}
              style={{
                ...GRID_BUTTON,
                background: searchHov ? "var(--ui-hover-bg)" : palette.info,
                color: searchHov ? "var(--ui-hover-text)" : readableTextColor(palette.info),
                border: searchHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
              }}
            >
              Search
            </button>
          </Tooltip>
          <Tooltip content="Add files or directories" style={GRID_CELL}>
            <button
              onClick={handleAddFiles}
              aria-label="add files"
              {...addHovH}
              style={{
                ...GRID_BUTTON,
                background: addHov ? "var(--ui-hover-bg)" : palette.info,
                color: addHov ? "var(--ui-hover-text)" : readableTextColor(palette.info),
                border: addHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
              }}
            >
              ✚ Add
            </button>
          </Tooltip>
          <div style={GRID_CELL} data-mode-menu>
            <Tooltip
              content={
                planMode
                  ? "Mode: Plan (read-only)"
                  : autoApproveMode
                    ? "Mode: Auto-approve (trusted dirs)"
                    : agentMode
                      ? "Mode: Agent (full auto-approve)"
                      : "Mode: Normal (prompt per tool)"
              }
              style={{ display: "grid", width: "100%" }}
            >
              <button
                ref={modeBtnRef}
                onClick={() => setShowModeMenu((p) => !p)}
                aria-label="select mode"
                {...modeHovH}
                style={{
                  ...GRID_BUTTON,
                  background: modeHov ? "var(--ui-hover-bg)" : palette.info,
                  color: modeHov ? "var(--ui-hover-text)" : readableTextColor(palette.info),
                  border: modeHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
                }}
              >
                {planMode ? "📋 Plan" : autoApproveMode ? "🔒 Auto-approve" : agentMode ? "🚨 Agent" : "✋ Normal"}
              </button>
            </Tooltip>
            {showModeMenu && (
              <MenuPopover
                anchor={modeBtnRef}
                align="end"
                placement="top"
                dataModeMenu
                style={{
                  width: "30em",
                  background: "var(--chrome-bg-surface)",
                  border: "1px solid var(--chrome-border)",
                  borderRadius: 6,
                  overflow: "hidden",
                }}
              >
                {[
                  { value: "plan" as const, label: "📋 Plan (read-only)" },
                  { value: "normal" as const, label: "✋ Normal (prompt per tool)" },
                  { value: "auto_approve" as const, label: "🔒 Auto-approve (trusted dirs)" },
                  { value: "agent" as const, label: "🚨 Agent (full auto-approve)" },
                ].map((entry) => {
                  const active = entry.value === "plan" ? planMode : entry.value === "auto_approve" ? autoApproveMode : entry.value === "agent" ? agentMode : !planMode && !autoApproveMode && !agentMode;
                  return (
                    <div
                      key={entry.value}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        onSelectMode?.(entry.value);
                        setShowModeMenu(false);
                      }}
                      style={{
                        padding: "6px 10px",
                        cursor: "pointer",
                        fontFamily: "var(--ui-mono)",
                        fontSize: 12,
                        display: "flex",
                        gap: 10,
                        borderBottom: "1px solid var(--chrome-border)",
                        background: active ? "var(--ui-hover-bg)" : "transparent",
                        color: active ? "var(--ui-hover-text)" : "var(--ui-text-primary)",
                      }}
                    >
                      <span style={{ flex: 1 }}>{entry.label}</span>
                      {active && <span>✓</span>}
                    </div>
                  );
                })}
              </MenuPopover>
            )}
          </div>
          {/* Separate from the mode menu since sandbox composes with any mode.
              The button owns its own three-state colour and its popover — see
              `SandboxMenu`, which also carries the permissions themselves. */}
          <SandboxMenu
            enabled={sandboxMode}
            effective={sandboxEffective}
            permissions={sandboxPermissions}
            // Agent mode is the only bypass `approvals_bypassed()` counts
            // (auto-approve keeps a human in the loop), so it is the only mode
            // in which the network row's `Ask` cannot raise its prompt.
            promptAvailable={!agentMode}
            onSetEnabled={(enabled) => onSetSandbox?.(enabled)}
            onSetPermissions={(p) => onSetSandboxPermissions?.(p)}
          />
          <Tooltip
            content={cwd
              ? "Credentials the agent may use in this project (values are never shown)"
              : "Open a project to manage its credentials"}
            style={GRID_CELL}
          >
            <button
              onClick={() => setShowSecrets(true)}
              disabled={!cwd}
              aria-label="secrets"
              {...secretsHovH}
              style={{
                ...GRID_BUTTON,
                background: secretsHov ? "var(--ui-hover-bg)" : "var(--ui-control-surface)",
                color: secretsHov ? "var(--ui-hover-text)" : "var(--ui-text-secondary)",
                border: secretsHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
                padding: "6px 6px",
                cursor: cwd ? "pointer" : "default",
              }}
            >
              🔑
            </button>
          </Tooltip>
          {onEnsureSession && (
            <PeerButton
              sessionId={sessionId}
              onEnsureSession={onEnsureSession}
              cellStyle={GRID_CELL}
              buttonStyle={GRID_BUTTON}
            />
          )}
          <Tooltip content="Saved prompts" style={GRID_CELL}>
            <button
              onClick={() => setShowPrompts(true)}
              aria-label="prompts"
              {...promptsHovH}
              style={{
                ...GRID_BUTTON,
                background: promptsHov ? "var(--ui-hover-bg)" : palette.thinking,
                color: promptsHov ? "var(--ui-hover-text)" : readableTextColor(palette.thinking),
                border: promptsHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
              }}
            >
              Prompts
            </button>
          </Tooltip>
          {/* Separate buttons: folding into one `busy ? Cancel : Send` would remove
              the only way to stop a turn while typing a follow-up to it. */}
          <Tooltip
            content={willQueue ? "Add to the queue — runs when this turn finishes" : "Send message"}
            style={GRID_CELL}
          >
            <button
              onClick={submit}
              disabled={!canSend}
              {...sendHovH}
              aria-label={willQueue ? "queue message" : "send message"}
              style={{
                ...GRID_BUTTON,
                background: !canSend
                  ? "var(--ui-control-surface)"
                  : sendHov ? "var(--ui-hover-bg)" : colors.accent_primary,
                color: !canSend
                  ? "var(--ui-text-dim)"
                  : sendHov ? "var(--ui-hover-text)" : readableTextColor(colors.accent_primary),
                border: canSend && sendHov
                  ? "1px solid var(--ui-hover-bg)"
                  : "1px solid transparent",
                cursor: !canSend ? "default" : "pointer",
                fontWeight: 600,
              }}
            >
              {willQueue ? "⏱ Queue" : "➤ Send"}
            </button>
          </Tooltip>
          {busy && (
            <Tooltip content="Cancel" style={GRID_CELL}>
              <button
                onClick={onCancel}
                {...cancelHovH}
                aria-label="cancel"
                style={{
                  ...GRID_BUTTON,
                  background: cancelHov ? "var(--ui-hover-bg)" : palette.error,
                  color: cancelHov ? "var(--ui-hover-text)" : readableTextColor(palette.error),
                  border: cancelHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
                }}
              >
                ❌ Cancel
              </button>
            </Tooltip>
          )}
          <Tooltip content="Settings" style={GRID_CELL}>
            <button
              onClick={() => useUiStore.getState().openSettings(cwd)}
              aria-label="settings"
              {...settingsHovH}
              style={{
                ...GRID_BUTTON,
                background: settingsHov ? "var(--ui-hover-bg)" : palette.system,
                color: settingsHov ? "var(--ui-hover-text)" : readableTextColor(palette.system),
                border: settingsHov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
              }}
            >
              ⚙ Settings
            </button>
          </Tooltip>
        </div>
      </div>
      )}
      {showSecrets && cwd && (
        <SecretsModal cwd={cwd} onClose={() => setShowSecrets(false)} />
      )}
      {showPrompts && (
        <PromptsModal
          open={showPrompts}
          onClose={() => setShowPrompts(false)}
          onFill={(text) => { setText(text); setShowPrompts(false); }}
          onSubmit={(text) => { setText(""); setShowPrompts(false); onSend(text); }}
        />
      )}
    </div>
  );
}
