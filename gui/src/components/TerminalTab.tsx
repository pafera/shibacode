import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { closeTerminal, resizePty, spawnShell, writePty } from "../bridge/commands";
import { listen } from "@tauri-apps/api/event";
import { useThemeStore } from "../stores/theme";
import { useSettingsStore } from "../stores/settings";
import { resolveTerminalTheme } from "../theme/terminalTheme";
import { installCopyOnSelect } from "../lib/copyOnSelect";
import { tabSnapshotRegistry } from "../lib/tabSnapshot";
import { terminalPtyRegistry } from "../lib/terminalStatus";
import "@xterm/xterm/css/xterm.css";
import { MONO_FONT_FAMILY } from "../lib/fonts";

// WebGL contexts live across all mounted tabs. Only the active tab attaches a
// WebglAddon (disposed when hidden) — WKWebView caps simultaneous contexts (~16).
let liveWebglContexts = 0;

interface PtyOutputPayload {
  session_id: number;
  data: number[];
}

interface TerminalTabProps {
  /** The UI tab id, used to register this terminal's live thumbnail snapshot. */
  tabId: string;
  /** The working directory to spawn the shell in. */
  cwd: string;
  /** Whether this tab is currently the visible/active one. */
  active: boolean;
}

export default function TerminalTab({ tabId, cwd, active }: TerminalTabProps) {
  // Numeric session id from spawn_shell; a ref (not state) since it's only read
  // inside long-lived closures that must not capture a stale value.
  const ptyIdRef = useRef<number | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const webglAddonRef = useRef<WebglAddon | null>(null);
  const webglCountedRef = useRef(false);

  // The terminal palette is derived from the active chrome theme, so switching
  // a preset (or overriding a slot) recolors the terminal live.
  const appearance = useThemeStore((s) => s.appearance);

  // Keep a ref for `active` so long-lived closures (ResizeObserver, etc.) see
  // the latest value without being re-created on every prop change.
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const disposeWebgl = useCallback(() => {
    if (webglCountedRef.current) {
      liveWebglContexts -= 1;
      webglCountedRef.current = false;
    }
    const addon = webglAddonRef.current;
    webglAddonRef.current = null;
    if (addon) {
      try {
        addon.dispose();
      } catch {
        // Already disposed by xterm (e.g. on context loss) — nothing to do.
      }
    }
  }, []);

  const ensureWebglAttached = useCallback(() => {
    const terminal = terminalRef.current;
    if (!terminal || webglAddonRef.current) return;
    const webgl = new WebglAddon();
    // Rare, since only the active tab holds a context; re-attaches fresh on next activation.
    webgl.onContextLoss(() => disposeWebgl());
    try {
      terminal.loadAddon(webgl);
      webglAddonRef.current = webgl;
      liveWebglContexts += 1;
      webglCountedRef.current = true;
    } catch {
      // WebGL unavailable in this environment — DOM renderer fallback is fine.
    }
  }, [disposeWebgl]);

  // Spawn the PTY on mount, close on unmount; Terminal widget torn down only on
  // unmount, so scrollback survives tab switches (pane stays mounted, hidden in App.tsx).
  useEffect(() => {
    if (!containerRef.current || terminalRef.current) return;

    const terminal = new Terminal({
      // Read latest appearance directly: this effect runs once (empty deps); the
      // theme effect below keeps the palette in sync after later changes.
      theme: resolveTerminalTheme(useThemeStore.getState().appearance),
      // The literal face list, not var(--ui-mono): xterm measures on a canvas
      // and a zero-metric face would size every row to 0px (lib/fonts.ts).
      fontFamily: MONO_FONT_FAMILY,
      fontSize: 13,
      cursorStyle: "block",
      cursorBlink: true,
      scrollback: 10000,
    });

    const fitAddon = new FitAddon();
    const linksAddon = new WebLinksAddon();

    terminal.loadAddon(fitAddon);
    terminal.loadAddon(linksAddon);
    terminal.open(containerRef.current);
    fitAddon.fit();

    // `enabled` read at selection time so the settings toggle takes effect without remounting.
    const uninstallCopyOnSelect = installCopyOnSelect(terminal, {
      enabled: () => useSettingsStore.getState().copyOnSelect,
    });

    // Encoding to bytes/number[] matches the `write_pty` backend contract.
    terminal.onData((data) => {
      const id = ptyIdRef.current;
      if (id === null) return;
      const bytes = Array.from(new TextEncoder().encode(data));
      writePty(id, bytes).catch(console.error);
    });

    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;

    if (activeRef.current) {
      ensureWebglAttached();
      terminal.focus();
    }

    // Subscribe before spawning: the shell's first prompt can arrive before spawn_shell
    // resolves, and host events have no replay buffer. Buffer until the id is known, then
    // filter and replay only this session's bytes.
    let closed = false;
    const early: PtyOutputPayload[] = [];
    const unlistenPromise = listen<PtyOutputPayload>("pty_output", (event) => {
      const term = terminalRef.current;
      if (!term) return;
      const id = ptyIdRef.current;
      if (id === null) {
        // Session id not known yet — buffer; replayed (and filtered) on resolve.
        early.push(event.payload);
        return;
      }
      if (event.payload.session_id !== id) return;
      term.write(new Uint8Array(event.payload.data));
    });

    spawnShell(cwd).then((id) => {
      if (closed) {
        // Unmounted before the promise resolved — close immediately.
        closeTerminal(id).catch(console.error);
        return;
      }
      ptyIdRef.current = id;
      // Keep only our own (another tab spawning concurrently may have interleaved here).
      const term = terminalRef.current;
      if (term) {
        for (const p of early) {
          if (p.session_id === id) term.write(new Uint8Array(p.data));
        }
      }
      early.length = 0;
    }).catch((err) => {
      // Surface in the pane: a release WKWebView has no visible console.
      terminalRef.current?.write(`\r\n\x1b[31mfailed to start shell: ${err}\x1b[0m\r\n`);
    });

    return () => {
      closed = true;
      unlistenPromise.then((fn) => fn()).catch(console.error);
      uninstallCopyOnSelect();
      disposeWebgl();
      terminal.dispose();
      terminalRef.current = null;
      fitAddonRef.current = null;

      const id = ptyIdRef.current;
      if (id !== null) {
        closeTerminal(id).catch(console.error);
        ptyIdRef.current = null;
      }
    };
    // cwd is fixed for the lifetime of this tab; eslint-disable is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // xterm's `options.theme` is reactive; reassigning repaints the buffer.
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.options.theme = resolveTerminalTheme(appearance);
    }
  }, [appearance]);

  // Layout effect to avoid a flash of the DOM renderer before WebGL attaches.
  useLayoutEffect(() => {
    if (active) {
      ensureWebglAttached();
      fitAddonRef.current?.fit();
      terminalRef.current?.focus();
      const dims = fitAddonRef.current?.proposeDimensions();
      const id = ptyIdRef.current;
      if (dims && id !== null) {
        resizePty(id, dims.cols, dims.rows).catch(() => {});
      }
    } else {
      disposeWebgl();
    }
  }, [active, ensureWebglAttached, disposeWebgl]);

  // Live-read viewport text for the Overview's thumbnail (its own refresh tick pulls
  // it) rather than a second xterm/WebGL instance, which would count against WKWebView's
  // ~16-context ceiling. Trims trailing blanks so an idle shell isn't a wall of empty rows.
  useEffect(() => {
    const snapshot = (): string[] => {
      const terminal = terminalRef.current;
      if (!terminal) return [];
      const buf = terminal.buffer.active;
      const lines: string[] = [];
      for (let i = 0; i < terminal.rows; i++) {
        const line = buf.getLine(buf.baseY + i);
        lines.push(line ? line.translateToString(true) : "");
      }
      while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
      return lines;
    };
    tabSnapshotRegistry.set(tabId, snapshot);
    return () => {
      // Only remove our own entry — a fast remount could have already replaced it.
      if (tabSnapshotRegistry.get(tabId) === snapshot) tabSnapshotRegistry.delete(tabId);
    };
  }, [tabId]);

  // The sidebar's terminal leaf polls `pty_status`, and the pty id lives in this
  // component's ref — so publish a getter for it, same pattern as the snapshot.
  useEffect(() => {
    const get = () => ptyIdRef.current;
    terminalPtyRegistry.set(tabId, get);
    return () => {
      if (terminalPtyRegistry.get(tabId) === get) terminalPtyRegistry.delete(tabId);
    };
  }, [tabId]);

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (!activeRef.current || !fitAddonRef.current) return;
      fitAddonRef.current.fit();
      const dims = fitAddonRef.current.proposeDimensions();
      const id = ptyIdRef.current;
      if (dims && id !== null) {
        resizePty(id, dims.cols, dims.rows).catch(() => {});
      }
    });
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []); // stable — container ref doesn't change after mount

  // Parent (App.tsx) controls visibility via display:none/flex; position:absolute +
  // inset:0 here so xterm fills the pane correctly once visible.
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
      }}
    >
      <div
        ref={containerRef}
        style={{
          position: "absolute",
          inset: 0,
          // Same slot the derived terminal background uses, so the pane behind
          // xterm matches while it mounts/refits.
          background: "var(--chrome-bg-deep)",
        }}
      />
    </div>
  );
}
