import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { browserClosePane, browserOpenUrl, browserPageInfo, browserPermissions, browserReloadPage, browserResizeViewport, browserSetBounds, browserSetPermissions } from "../bridge/commands";
import { useUiStore } from "../stores/ui";
import { useDockStore } from "../stores/dock";
import { isSideEdge } from "../lib/dock";
import { useThemeStore } from "../stores/theme";
import { useHover } from "../hooks/useHover";
import { readableTextColor, resolveUiThemeColors } from "../theme/uiTheme";
import { pillPalette } from "../lib/statusFormat";
import type { BrowserOpenRequest, BrowserPermissions, PageInfo, PaneEvent, PermissionRequestEvent, PermissionsEvent, PermissionsView, ViewportEvent, ViewportInfo } from "../types";

export type { PageInfo };

/**
 * The right-hand browser pane, one per tab that has the browser open.
 *
 * React renders only the chrome — address bar and controls, at the *bottom*
 * (see that row's comment) — and an empty well. The page
 * itself is a **native child webview** that the host positions over that well —
 * so this component's whole job is to keep the two rectangles in agreement
 * and to get out of the way when something is drawn on top.
 *
 * The native view ignores `z-index`: it composites above every DOM element in
 * the window regardless of stacking order. A modal, the command palette, the
 * peeking sidebar or the Overview overlay would therefore appear *behind* the
 * page. Rather than teach each of those about the pane — a list that would be
 * wrong the first time somebody adds an overlay — `isCovered` asks the DOM
 * directly, by hit-testing the well. Anything that covers it, known or not,
 * hides the webview.
 *
 * The same mechanism is what makes the pane per-tab rather than per-app: an
 * inactive tab's pane stays mounted (so its page, cookies and console survive
 * the switch) but is `display: none`, and a zero-sized well reads as covered —
 * so switching to a tab that never opened the browser hides every webview.
 */
const SAMPLE_POINTS: Array<[number, number]> = [
  [0.5, 0.5],
  [0.08, 0.08],
  [0.92, 0.08],
  [0.08, 0.92],
  [0.92, 0.92],
];

/** How often the occlusion hit-test runs while the pane is open. */
const OCCLUSION_POLL_MS = 150;

/**
 * The bottom toolbar's switches, in blast-radius order.
 *
 * Each one is a capability the `browser` tool checks before it acts, so what
 * is drawn here is the whole of what the agent may do to the page — not a
 * preference the backend consults and then does as it likes anyway.
 *
 * `script` is last and defaults off because it is the only one whose reach is
 * not bounded by the pane: a script runs with the page's cookies and origin.
 * Turning it on IS the authorization (there is no second modal per call), and
 * the grant is pinned to the origin it was granted for — which is why the
 * switch can read as on-but-suspended after the page navigates away.
 */
const SWITCHES: Array<{ key: keyof BrowserPermissions; label: string; hint: string }> = [
  { key: "navigate", label: "Navigate", hint: "Let the agent open and reload pages here. Each new origin is still approved separately." },
  { key: "read", label: "Read", hint: "Let the agent read this page's text, title and console back into the conversation." },
  { key: "capture", label: "Screenshot", hint: "Let the agent capture the pane and look at the result." },
  { key: "script", label: "Run JavaScript", hint: "Let the agent run scripts in this page — click things, fill forms, measure layout. Runs with the page's cookies, so it is granted per origin and revoked when the page navigates away." },
];

const DEFAULT_PERMISSIONS: BrowserPermissions = { navigate: true, read: true, capture: true, script: false };

/**
 * The height every control in the pane's two bottom rows shares.
 *
 * The address input used to be sized by its own padding and came out shorter
 * than the switch pills beside it — at 12px text and `3px 6px` of padding it
 * rendered as a thin strip with the URL's ascenders clipped top and bottom
 * (browser.pane.webp). One shared height, applied with `box-sizing: border-box`
 * and no vertical padding, is what keeps the field and the pills on one line.
 */
const CONTROL_H = 30;

/**
 * The keyframes the busy indicator needs.
 *
 * There is no global stylesheet in this app (every component styles itself),
 * so the animation ships with the component that uses it, exactly as
 * `SpinningRing` and `ToolbarButton` do. Duplicate `@keyframes` across mounted
 * panes are harmless: the last definition wins and they are identical.
 */
const NAV_KEYFRAMES = `
@keyframes bp-spin { to { transform: rotate(360deg) } }
`;

/** A 14px stroke glyph on the same 24-grid the conversation toolbar uses. */
function NavIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const GoIcon = () => (
  <NavIcon>
    <path d="M4 12h15" />
    <path d="M13 6l6 6-6 6" />
  </NavIcon>
);

const ReloadIcon = () => (
  <NavIcon>
    <path d="M20.2 12a8.2 8.2 0 1 1-2.7-6.1" />
    <path d="M20.6 3.6v4.8h-4.8" />
  </NavIcon>
);

const CloseIcon = () => (
  <NavIcon>
    <path d="M6.4 6.4l11.2 11.2" />
    <path d="M17.6 6.4L6.4 17.6" />
  </NavIcon>
);

const RestoreIcon = () => (
  <NavIcon>
    <path d="M14 4h6v6" />
    <path d="M20 4l-7.4 7.4" />
    <path d="M10 20H4v-6" />
    <path d="M4 20l7.4-7.4" />
  </NavIcon>
);

/**
 * One navigation action, drawn as a pill.
 *
 * These were plain `<button>`s: unstyled, so the platform's default chrome
 * leaked in (the screenshot's submit, reload and close read as three different
 * widgets), and sized by their glyph, which left them shorter than the address
 * field they sit beside. A pill is the shape the rest of this pane already
 * speaks — the permission switches above are the same 999px radius — so the
 * two rows read as one control surface.
 */
function NavPill({
  label,
  hint,
  onClick,
  disabled = false,
  spinning = false,
  children,
}: {
  label: string;
  hint: string;
  onClick: () => void;
  disabled?: boolean;
  spinning?: boolean;
  children: React.ReactNode;
}) {
  const [hov, hovH] = useHover();
  const active = !disabled;
  return (
    <button
      type="button"
      aria-label={label}
      title={hint}
      onClick={onClick}
      disabled={disabled}
      {...(active ? hovH : {})}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        height: CONTROL_H,
        padding: "0 12px",
        flexShrink: 0,
        boxSizing: "border-box",
        borderRadius: 999,
        background: active && hov ? "var(--ui-hover-bg)" : "var(--ui-control-surface)",
        color: active && hov ? "var(--ui-hover-text)" : "var(--chrome-fg-main)",
        border: `1px solid ${active && hov ? "var(--ui-hover-bg)" : "var(--ui-control-border, transparent)"}`,
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        cursor: active ? "pointer" : "default",
        opacity: active ? 1 : 0.4,
      }}
    >
      <span
        style={{
          display: "inline-flex",
          animation: spinning ? "bp-spin 900ms linear infinite" : undefined,
        }}
      >
        {children}
      </span>
    </button>
  );
}

/**
 * One capability switch, drawn as a pill: green for on, red for off, and the
 * warning hue for on-but-suspended.
 *
 * Its own component because each pill owns a `useHover` — a hook cannot run
 * inside the `SWITCHES.map`. Everything but the shape is the composer's button
 * styling (same palette slots, same hover swap, same monospace 12px), so the
 * two rows of controls read as one system.
 */
function PermissionSwitch({
  label,
  hint,
  on,
  suspended,
  requested,
  onToggle,
}: {
  label: string;
  hint: string;
  on: boolean;
  suspended: boolean;
  requested: boolean;
  onToggle: () => void;
}) {
  const [hov, hovH] = useHover();
  const appearance = useThemeStore((s) => s.appearance);
  const palette = pillPalette(resolveUiThemeColors(appearance));
  const bg = suspended ? palette.warning : on ? palette.success : palette.error;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on && !suspended}
      title={requested ? `The agent is waiting for this — turn it on to let it continue.\n\n${hint}` : suspended ? `${hint}\n\nSuspended: the page has left the origin this was turned on for. Re-open that origin, or toggle this off and on again here.` : hint}
      onClick={onToggle}
      {...hovH}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        background: hov ? "var(--ui-hover-bg)" : bg,
        color: hov ? "var(--ui-hover-text)" : readableTextColor(bg),
        border: hov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
        outline: requested ? `2px solid ${palette.warning}` : "none",
        outlineOffset: 2,
        borderRadius: 999,
        padding: "6px 14px",
        cursor: "pointer",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        whiteSpace: "nowrap",
      }}
    >
      <span aria-hidden="true">{suspended ? "!" : on ? "✓" : "–"}</span>
      {label}
    </button>
  );
}

/**
 * Coerce whatever came over the bridge into a usable view.
 *
 * The switches are rendered from this on every frame, so a payload missing a
 * key — an older backend, a command that resolved with something else — would
 * take the whole pane down with it, page and all. Every unknown field falls
 * back to the *default*, which has scripting off: the one direction in which
 * being wrong is safe.
 */
export function normalizePermissions(raw: unknown): PermissionsView {
  const view = (raw ?? {}) as Partial<PermissionsView>;
  const got = (view.permissions ?? {}) as Partial<BrowserPermissions>;
  const pick = (k: keyof BrowserPermissions) =>
    typeof got[k] === "boolean" ? (got[k] as boolean) : DEFAULT_PERMISSIONS[k];
  return {
    permissions: {
      navigate: pick("navigate"),
      read: pick("read"),
      capture: pick("capture"),
      script: pick("script"),
    },
    scriptInScope: view.scriptInScope !== false,
  };
}

export function isCovered(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return true;
  // No hit-testing available (jsdom, a very old engine): assume clear rather
  // than permanently hiding the pane. Every real WebView has it.
  if (typeof document.elementFromPoint !== "function") return false;
  for (const [fx, fy] of SAMPLE_POINTS) {
    const top = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
    // `null` means the point is outside the viewport — the pane is partly
    // offscreen, which is as good a reason to stand down as an overlay.
    if (!top) return true;
    if (top !== el && !el.contains(top)) return true;
  }
  return false;
}

/** `paneId` is the owning tab's id; `sessionId` is that tab's live session, or
 *  undefined while it has none (a chat before its first message, a terminal or
 *  settings tab — all of which can still browse by hand). */
export function BrowserPane({ paneId, sessionId }: { paneId: string; sessionId?: string }) {
  const setBrowserOpen = useUiStore((s) => s.setBrowserOpen);
  // On a left/right edge the pane is a tall narrow strip: the address field
  // and the action pills stack as separate rows, and the separator faces the
  // centre from whichever edge the panel sits on.
  const edge = useDockStore((s) => s.panels.browser.edge);
  const side = isSideEdge(edge);
  const wellRef = useRef<HTMLDivElement>(null);
  const [address, setAddress] = useState("");
  // Focus is state, not `:focus`: every style here is inline, and the address
  // field needs a visible ring — it is the one control in the pane a keyboard
  // user lands in first.
  const [addressFocused, setAddressFocused] = useState(false);
  const [page, setPage] = useState<PageInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Set only while the `browser` tool holds the page at a size the pane is
  // not. `null` means the page is laid out at the well's own rectangle, which
  // is also what the reset button returns it to.
  const [viewport, setViewport] = useState<ViewportInfo | null>(null);
  // What the agent is allowed to do here. Optimistic on toggle, then replaced
  // by what the backend actually settled on — turning scripting on for a pane
  // with no page open cannot take effect, and the switch has to say so rather
  // than showing a grant that does not exist.
  const [perms, setPerms] = useState<PermissionsView>({
    permissions: DEFAULT_PERMISSIONS,
    scriptInScope: true,
  });
  // The switch the agent is blocked on, if any.
  const [requested, setRequested] = useState<keyof BrowserPermissions | null>(null);

  // Last bounds pushed to the host, so a poll that finds nothing changed costs no
  // IPC. Without this the 150 ms occlusion tick would be 150 ms of round trips.
  const lastSent = useRef<string>("");

  const syncBounds = useCallback(() => {
    const el = wellRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const visible = !isCovered(el);
    // `sessionId` is part of the key, not just the payload: a session opens
    // lazily, and the bounds it arrives with are otherwise unchanged — so
    // without it the binding the `browser` tool resolves through would never
    // be published.
    const key = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(
      r.height,
    )},${visible},${sessionId ?? ""}`;
    if (key === lastSent.current) return;
    lastSent.current = key;
    browserSetBounds(paneId, sessionId ?? null, r.x, r.y, r.width, r.height, visible).catch((e) =>
      console.error("browser_set_bounds failed:", e),
    );
  }, [paneId, sessionId]);

  // Three independent things move the well: layout (ResizeObserver), the
  // window (resize/scroll), and overlays appearing above it (the poll). All
  // three funnel into the same idempotent sync.
  useEffect(() => {
    const el = wellRef.current;
    if (!el) return;
    syncBounds();
    const ro = new ResizeObserver(syncBounds);
    ro.observe(el);
    const onWindow = () => syncBounds();
    window.addEventListener("resize", onWindow);
    window.addEventListener("scroll", onWindow, true);
    const timer = window.setInterval(syncBounds, OCCLUSION_POLL_MS);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onWindow);
      window.removeEventListener("scroll", onWindow, true);
      window.clearInterval(timer);
    };
  }, [syncBounds]);

  // Unmounting the pane must take the native view with it: a child webview
  // outlives its React placeholder and would otherwise sit over the
  // conversation with nothing left to reposition it.
  useEffect(
    () => () => {
      browserClosePane(paneId).catch(() => {});
    },
    [paneId],
  );

  // The agent opened a page while the pane was already mounted — adopt its URL
  // so the address bar is not lying about what is on screen.
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      browserPageInfo(paneId)
        .then((info) => {
          if (!alive || !info) return;
          setPage(info);
          setAddress(info.url === "about:blank" ? "" : info.url);
        })
        .catch(() => {});
      // Same tick, because a scripting grant is revoked by the PAGE moving
      // off the origin it was granted for. Nothing in the toolbar can notice
      // that on its own, and a switch that claims a grant the backend has
      // already dropped is the one state this must never show.
      browserPermissions(paneId)
        .then((view) => {
          if (alive && view) setPerms(normalizePermissions(view));
        })
        .catch(() => {});
    };
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [paneId]);

  const go = useCallback(
    (url: string) => {
      const target = url.trim();
      if (!target) return;
      setBusy(true);
      setError(null);
      browserOpenUrl(paneId, target)
        .then((info) => {
          setPage(info);
          setAddress(info.url);
        })
        .catch((e) => setError(String(e)))
        .finally(() => setBusy(false));
    },
    [paneId],
  );

  // The `browser` tool's resize is the only writer the pane cannot see
  // coming, so the size it settled on arrives as an event rather than a
  // return value. `overridden: false` is the tool restoring the pane's own
  // size — there is nothing to show or reset then.
  useEffect(() => {
    const unlisten = listen<ViewportEvent>("browser-viewport-changed", (e) => {
      // Every tab's pane hears every pane's event; only ours is ours.
      if (e.payload.paneId !== paneId) return;
      setViewport(e.payload.overridden ? e.payload : null);
    });
    return () => {
      unlisten.then((f) => f()).catch(() => {});
    };
  }, [paneId]);

  useEffect(() => {
    const unlisten = listen<PermissionRequestEvent>("browser-permission-requested", (e) => {
      if (e.payload.paneId !== paneId) return;
      setRequested(e.payload.key);
    });
    return () => {
      unlisten.then((f) => f()).catch(() => {});
    };
  }, [paneId]);

  useEffect(() => {
    const unlisten = listen<PermissionsEvent>("browser-permissions-changed", (e) => {
      if (e.payload.paneId !== paneId) return;
      setPerms(normalizePermissions(e.payload));
    });
    return () => {
      unlisten.then((f) => f()).catch(() => {});
    };
  }, [paneId]);

  const toggle = useCallback(
    (key: keyof BrowserPermissions) => {
      const next = { ...perms.permissions, [key]: !perms.permissions[key] };
      setError(null);
      // Optimistic, so the switch moves under the finger; the answer replaces
      // it either way.
      setPerms((p) => ({ ...p, permissions: next }));
      browserSetPermissions(paneId, next)
        .then((settled) =>
          setPerms((p) => ({
            ...p,
            permissions: normalizePermissions({ permissions: settled }).permissions,
          })),
        )
        .catch((e) => {
          setError(String(e));
          setPerms((p) => ({ ...p, permissions: perms.permissions }));
        });
    },
    [paneId, perms.permissions],
  );

  const resetViewport = useCallback(() => {
    setError(null);
    browserResizeViewport(paneId, null, null)
      .then(() => setViewport(null))
      .catch((e) => setError(String(e)));
  }, [paneId]);

  const reload = useCallback(() => {
    setBusy(true);
    setError(null);
    browserReloadPage(paneId)
      .then((info) => {
        setPage(info);
        setAddress(info.url);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setBusy(false));
  }, [paneId]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minWidth: 0,
        background: "var(--chrome-bg-main)",
        borderLeft: edge === "right" ? "1px solid var(--ui-control-border, transparent)" : undefined,
        borderRight: edge === "left" ? "1px solid var(--ui-control-border, transparent)" : undefined,
        borderBottom: edge === "top" ? "1px solid var(--ui-control-border, transparent)" : undefined,
        borderTop: edge === "bottom" ? "1px solid var(--ui-control-border, transparent)" : undefined,
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: NAV_KEYFRAMES }} />

      {/* The well. Deliberately empty: the native webview is composited over
          exactly this rectangle, so anything rendered here would be hidden
          behind a live page. The placeholder text only shows before the first
          navigation, when there is no webview yet. */}
      <div ref={wellRef} style={{ flex: 1, minHeight: 0, position: "relative" }}>
        {!page && (
          <div
            style={{
              position: "absolute",
              inset: 12,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              border: "1px dashed var(--ui-control-border, transparent)",
              borderRadius: 10,
              fontSize: 12,
              lineHeight: 1.5,
              opacity: 0.65,
              textAlign: "center",
              padding: 16,
            }}
          >
            Enter a URL below, or let the agent open one with the browser tool.
          </div>
        )}
      </div>

      {/* Below the well, not above it. A native webview composites over the
          whole DOM, so a banner drawn at the top of the pane is invisible the
          moment a page loads — which is exactly when a navigation error has
          something to say. */}
      {error && (
        <div
          role="alert"
          style={{
            margin: "6px 10px 0",
            padding: "6px 10px",
            borderRadius: 6,
            background: "var(--ui-danger-bg, transparent)",
            border: "1px solid var(--ui-danger-border, transparent)",
            color: "var(--ui-danger-text, var(--ui-danger, #c66))",
            fontSize: 11,
            lineHeight: 1.45,
            flexShrink: 0,
            overflowWrap: "anywhere",
          }}
        >
          {error}
        </div>
      )}

      {/* What the agent may do to this page. Between the page and the
          navigation chrome because it belongs to the page, not to the
          navigation — and because the last thing the user sees before looking
          at a rendered page should be what is allowed to touch it. */}
      <div
        role="group"
        aria-label="What the agent may do in this page"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 4,
          alignItems: "center",
          // Same horizontal padding as the address row below, so the two rows
          // share a left edge.
          padding: "6px 10px",
          borderTop: "1px solid var(--ui-control-border, transparent)",
          flexShrink: 0,
        }}
      >
        <span
          style={{
            fontSize: 11,
            color: "var(--ui-text-muted)",
            marginRight: 2,
            whiteSpace: "nowrap",
          }}
        >
          Agent may:
        </span>
        {SWITCHES.map(({ key, label, hint }) => {
          const on = perms.permissions[key];
          // The switch is on but the page has navigated off the origin it was
          // granted for. Drawn as a third state, because rendering it as
          // plain "on" would claim a capability the backend has already
          // withdrawn, and as plain "off" would lose the user's setting.
          const suspended = key === "script" && on && !perms.scriptInScope;
          return (
            <PermissionSwitch
              key={key}
              label={label}
              hint={hint}
              on={on}
              suspended={suspended}
              requested={requested === key}
              onToggle={() => toggle(key)}
            />
          );
        })}
      </div>

      {/* Navigation chrome, deliberately *below* the well and the switches
          rather than above them. The native webview is composited over the
          whole DOM, and a row at the top of the pane ends up under it — the
          address bar was there and could not be seen at all. What the user
          can see and click therefore lives at the bottom.

          One row, one height (`CONTROL_H`): the field and the three action
          pills are all pills of the same 999px radius, so the row reads as a
          single control bar instead of a text box with three unstyled buttons
          bolted on. */}
      <div
        style={{
          display: "flex",
          flexDirection: side ? "column" : "row",
          gap: 6,
          alignItems: side ? "stretch" : "center",
          padding: "8px 10px",
          borderTop: "1px solid var(--ui-control-border, transparent)",
          flexShrink: 0,
        }}
      >
        <input
          aria-label="Address"
          placeholder="localhost:5173"
          title={page?.title || undefined}
          value={address}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          onChange={(e) => setAddress(e.target.value)}
          onFocus={() => setAddressFocused(true)}
          onBlur={() => setAddressFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") go(address);
          }}
          style={{
            flex: side ? "none" : 1,
            width: side ? "100%" : undefined,
            minWidth: 0,
            height: CONTROL_H,
            boxSizing: "border-box",
            background: "var(--ui-control-surface)",
            color: "var(--chrome-fg-main)",
            border: `1px solid ${
              addressFocused ? "var(--ui-accent-primary)" : "var(--ui-control-border, transparent)"
            }`,
            borderRadius: 999,
            padding: "0 12px",
            fontSize: 12,
            // The input's content box is `CONTROL_H` minus its two borders; a
            // line box of exactly that height centres the URL instead of
            // pinning it to the top, which is what a bare `1` does in WebKit.
            lineHeight: `${CONTROL_H - 2}px`,
            fontFamily: "var(--ui-mono)",
          }}
        />
        <div
          style={{
            display: "flex",
            flexWrap: side ? "wrap" : "nowrap",
            gap: 6,
            alignItems: "center",
            flexShrink: 0,
          }}
        >
        <NavPill
          label="Go"
          hint="Open this address (Enter)"
          onClick={() => go(address)}
          disabled={busy || !address.trim()}
        >
          <GoIcon />
        </NavPill>
        {viewport && (
          <button
            type="button"
            aria-label={`Viewport ${viewport.width}×${viewport.height}, click to restore the pane's size`}
            title="The model set this viewport. Click to restore the pane's own size."
            onClick={resetViewport}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              height: CONTROL_H,
              padding: "0 12px",
              flexShrink: 0,
              boxSizing: "border-box",
              background: "var(--ui-control-surface)",
              color: "var(--chrome-fg-main)",
              border: "1px solid var(--ui-control-border, transparent)",
              borderRadius: 999,
              fontSize: 11,
              fontFamily: "var(--ui-mono)",
              whiteSpace: "nowrap",
              cursor: "pointer",
            }}
          >
            {viewport.width}×{viewport.height}
            <RestoreIcon />
          </button>
        )}
        <NavPill label="Reload" hint="Reload this page" onClick={reload} disabled={busy || !page} spinning={busy}>
          <ReloadIcon />
        </NavPill>
        <NavPill label="Close browser" hint="Close the browser pane" onClick={() => setBrowserOpen(paneId, false)}>
          <CloseIcon />
        </NavPill>
        </div>
      </div>
    </div>
  );
}

/**
 * Bridges the backend's pane events into the store.
 *
 * Mounted once at the app shell rather than inside `BrowserPane`, because the
 * event that matters most — the agent asking for a pane that is not open yet —
 * arrives precisely when the component does not exist.
 *
 * The request names a *session*, not a tab: the backend knows which agent
 * asked, and this side is the one that knows which tab is showing it. A
 * request for a session no tab is showing is dropped — the backend falls back
 * to a pane of its own rather than popping the browser open on some other
 * tab's conversation.
 */
export function useBrowserPaneEvents() {
  const setBrowserOpen = useUiStore((s) => s.setBrowserOpen);
  useEffect(() => {
    const unlisten = [
      listen<BrowserOpenRequest>("browser-open-requested", (e) => {
        const tab = useUiStore.getState().tabs.find((t) => t.sessionId === e.payload.sessionId);
        if (tab) setBrowserOpen(tab.id, true);
      }),
      listen<PaneEvent>("browser-closed", (e) => setBrowserOpen(e.payload.paneId, false)),
    ];
    return () => {
      unlisten.forEach((p) => p.then((f) => f()).catch(() => {}));
    };
  }, [setBrowserOpen]);
}
