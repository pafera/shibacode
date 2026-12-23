import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { NetworkPermission, SandboxPermissions } from "../types";
import { DEFAULT_SANDBOX_PERMISSIONS } from "../types";
import { Tooltip } from "./Tooltip";
import { MenuPopover } from "./MenuPopover";
import { useHover } from "../hooks/useHover";
import { resolveUiThemeColors, readableTextColor } from "../theme/uiTheme";
import { pillPalette } from "../lib/statusFormat";
import { osText, sandboxBackendText } from "../lib/platform";
import { useThemeStore } from "../stores/theme";
import { zoomVh } from "../lib/viewportUnits";

type BoolKey = Exclude<keyof SandboxPermissions, "network">;

const PERM_KEYS = [
  "network",
  "project_write",
  "temp_write",
  "cache_write",
  "credential_read",
  "git_metadata_write",
] as const;

const samePerms = (a: SandboxPermissions, b: SandboxPermissions) =>
  PERM_KEYS.every((k) => a[k] === b[k]);

/** One permission, and the consequence it buys. `when` may be a thunk so a
 *  platform-dependent example is chosen at render, not at module load. */
interface Capability {
  key: BoolKey;
  icon: string;
  label: string;
  when: string | (() => string);
}

/** The capability's hint, resolving the thunk when there is one. */
function whenText(cap: Capability): string {
  return typeof cap.when === "function" ? cap.when() : cap.when;
}

// The base design: three whole policies, most confined first. Each is a
// complete `SandboxPermissions`, so picking one is a single write that can
// never half-apply.
const PRESETS: {
  id: string;
  icon: string;
  name: string;
  desc: string;
  summary: string;
  recommended?: boolean;
  perms: SandboxPermissions;
}[] = [
  {
    id: "locked",
    icon: "🔒",
    name: "Locked down",
    desc: "Commands can look at the project, but change nothing and reach nothing.",
    summary: "no edits · no temp files · no downloads · no keys · no git config · no network",
    perms: {
      network: "deny",
      project_write: false,
      temp_write: false,
      cache_write: false,
      credential_read: false,
      git_metadata_write: false,
    },
  },
  {
    id: "standard",
    icon: "🛡",
    name: "Standard",
    recommended: true,
    desc: "Builds and tests work. Your keys and git config stay off-limits.",
    summary: "edits ✓ · temp ✓ · downloads ✓ · keys ✗ · git config ✗ · network asks",
    perms: { ...DEFAULT_SANDBOX_PERMISSIONS },
  },
  {
    id: "trusted",
    icon: "⚡",
    name: "Full trust",
    desc: "Everything on, including the open internet. For a repo you own.",
    summary: "edits ✓ · temp ✓ · downloads ✓ · keys ✓ · git config ✓ · network open",
    perms: {
      network: "allow",
      project_write: true,
      temp_write: true,
      cache_write: true,
      credential_read: true,
      git_metadata_write: true,
    },
  },
];

// The fine-tune drawer, in two groups rather than one list: the three writes
// ordinary work needs, then the two that only ever widen the boundary. A user
// scanning for "which of these is the risky one" should not have to read all
// five hints to find out.
const EVERYDAY: Capability[] = [
  {
    key: "project_write",
    icon: "📝",
    label: "Edit files in this project",
    when: "You'll need this to change code, run a formatter, or write build output.",
  },
  {
    key: "temp_write",
    icon: "🗂",
    label: "Write temp files",
    when: "Tools unpack and stage things in /tmp. Off breaks most builds.",
  },
  {
    key: "cache_write",
    icon: "📦",
    label: "Download & cache packages",
    when: "Cargo, npm and friends store what they fetch. Off means every download fails.",
  },
];

// Off by default, and the only two that widen the boundary past the built-in
// default — the same population the button's "+N" badge counts.
const SENSITIVE: Capability[] = [
  {
    key: "credential_read",
    icon: "🔑",
    label: "Read my keys and credentials",
    when: () =>
      osText(
        "~/.ssh, ~/.aws, ~/AppData/Roaming/GitHub CLI. On, a rogue command can copy them.",
        "~/.ssh, ~/.aws, ~/.gnupg, ~/.config/gh. On, a rogue command can copy them.",
      ),
  },
  {
    key: "git_metadata_write",
    icon: "🪝",
    label: "Change git config and hooks",
    when: "A hook is code your next git run executes — outside the sandbox. Needed for `git remote add`.",
  },
];

const NET: { value: NetworkPermission; label: string; when: string }[] = [
  {
    value: "ask",
    label: "Ask me first",
    when: "Pauses for a prompt before the session's first network call.",
  },
  {
    value: "allow",
    label: "Always allow",
    when: "Anything a shell command runs can reach the internet, unprompted.",
  },
  {
    value: "deny",
    label: "Never",
    when: "No network at all. Package downloads and `git fetch` fail.",
  },
];

const CHIP: CSSProperties = {
  flex: "none",
  borderRadius: 20,
  padding: "0 6px",
  fontSize: 9.5,
  fontWeight: 400,
  border: "1px solid var(--chrome-border)",
  color: "var(--ui-text-dim)",
};

/**
 * One-line state summary, shared by the button's tooltip and the StatusBar
 * pill so the two can never describe different sessions.
 */
export function buttonTooltip(
  enabled: boolean,
  effective: boolean,
  p: SandboxPermissions,
): string {
  const tick = (on: boolean) => (on ? "✓" : "✗");
  const state =
    `network: ${p.network} · project ${tick(p.project_write)} · temp ${tick(p.temp_write)} · ` +
    `caches ${tick(p.cache_write)} · credentials ${tick(p.credential_read)} · ` +
    `git config ${tick(p.git_metadata_write)}`;
  if (!enabled) {
    return "Sandbox: OFF — shell commands run unconfined. Click for the permission menu.";
  }
  if (!effective) {
    return `Sandbox: ON but NOT ENFORCED — ${sandboxBackendText()}, so commands run unconfined.`;
  }
  return `Sandbox: ON — ${state}. Click for the permission menu.`;
}

/** Keeps the composer's textarea focused: a click that moved focus would swallow the next keystroke. */
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

function Row({
  label,
  hint,
  checked,
  onToggle,
  warn,
  strong,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onToggle: () => void;
  warn?: boolean;
  strong?: boolean;
}) {
  const [hov, hovH] = useHover();
  return (
    <div
      role="menuitemcheckbox"
      aria-checked={checked}
      onMouseDown={keepFocus}
      onClick={onToggle}
      {...hovH}
      style={{
        display: "flex",
        gap: 8,
        padding: "6px 10px",
        cursor: "pointer",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        fontWeight: strong ? 600 : 400,
        background: hov ? "var(--ui-hover-bg)" : "transparent",
        color: hov ? "var(--ui-hover-text)" : undefined,
      }}
    >
      <span aria-hidden>{checked ? "☑" : "☐"}</span>
      <span style={{ flex: 1 }}>
        <span style={warn ? { color: "var(--status-waiting)" } : undefined}>{label}</span>
        {hint && (
          <div style={{ fontSize: 11, opacity: 0.7, whiteSpace: "normal" }}>{hint}</div>
        )}
      </span>
    </div>
  );
}

function PresetCard({
  preset,
  active,
  onPick,
}: {
  preset: (typeof PRESETS)[number];
  active: boolean;
  onPick: () => void;
}) {
  const [hov, hovH] = useHover();
  return (
    <button
      role="menuitemradio"
      aria-checked={active}
      onMouseDown={keepFocus}
      onClick={onPick}
      {...hovH}
      style={{
        display: "flex",
        gap: 10,
        padding: "9px 11px",
        width: "100%",
        textAlign: "left",
        cursor: "pointer",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        color: hov ? "var(--ui-hover-text)" : "inherit",
        background: hov ? "var(--ui-hover-bg)" : "transparent",
        border: `1px solid ${active ? "var(--ui-accent-primary)" : "var(--chrome-border)"}`,
        borderRadius: 7,
      }}
    >
      <span aria-hidden style={{ fontSize: 15, lineHeight: 1.25 }}>
        {preset.icon}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 600 }}>
          {preset.name}
          {preset.recommended && (
            <span style={{ ...CHIP, color: "var(--ui-status-favorite)", borderColor: "var(--ui-status-favorite)" }}>
              recommended
            </span>
          )}
        </span>
        <span style={{ display: "block", fontSize: 11, opacity: 0.75, marginTop: 2, whiteSpace: "normal" }}>
          {preset.desc}
        </span>
        <span style={{ display: "block", fontSize: 10.5, opacity: 0.55, marginTop: 4, whiteSpace: "normal" }}>
          {preset.summary}
        </span>
      </span>
    </button>
  );
}

function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      style={{
        flex: "none",
        width: 28,
        height: 15,
        borderRadius: 8,
        marginTop: 2,
        position: "relative",
        transition: "background 120ms",
        background: on ? "var(--ui-status-favorite)" : "var(--ui-control-surface)",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 2,
          left: on ? 15 : 2,
          width: 11,
          height: 11,
          borderRadius: "50%",
          transition: "left 120ms",
          background: "var(--chrome-bg-main)",
        }}
      />
    </span>
  );
}

/** A fine-tune row: the permission as a consequence, with the switch on the right. */
function CapabilityRow({
  cap,
  checked,
  risky,
  onToggle,
}: {
  cap: Capability;
  checked: boolean;
  risky?: boolean;
  onToggle: () => void;
}) {
  const [hov, hovH] = useHover();
  return (
    <div
      role="menuitemcheckbox"
      aria-checked={checked}
      onMouseDown={keepFocus}
      onClick={onToggle}
      {...hovH}
      style={{
        display: "flex",
        gap: 9,
        padding: "8px 11px",
        cursor: "pointer",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        alignItems: "flex-start",
        borderTop: "1px solid var(--chrome-border)",
        borderLeft: risky ? "2px solid var(--ui-status-waiting)" : undefined,
        background: hov
          ? "var(--ui-hover-bg)"
          : risky
            ? "color-mix(in srgb, var(--ui-status-waiting) 6%, transparent)"
            : "transparent",
        color: hov ? "var(--ui-hover-text)" : undefined,
      }}
    >
      <span aria-hidden style={{ fontSize: 13, lineHeight: 1.35 }}>
        {cap.icon}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 7, fontWeight: 600 }}>
          {cap.label}
          <span
            style={
              risky
                ? { ...CHIP, color: "var(--ui-status-waiting)", borderColor: "var(--ui-status-waiting)" }
                : CHIP
            }
          >
            {risky ? "widens access" : "everyday"}
          </span>
        </span>
        <span style={{ display: "block", fontSize: 11, opacity: 0.7, marginTop: 2, whiteSpace: "normal" }}>
          {whenText(cap)}
        </span>
      </span>
      <Switch on={checked} />
    </div>
  );
}

function NetworkOption({
  option,
  active,
  onPick,
}: {
  option: (typeof NET)[number];
  active: boolean;
  onPick: () => void;
}) {
  const [hov, hovH] = useHover();
  return (
    <div
      role="menuitemradio"
      aria-checked={active}
      onMouseDown={keepFocus}
      onClick={onPick}
      {...hovH}
      style={{
        display: "flex",
        gap: 9,
        padding: "8px 11px",
        cursor: "pointer",
        fontFamily: "var(--ui-mono)",
        fontSize: 12,
        alignItems: "flex-start",
        borderTop: "1px solid var(--chrome-border)",
        background: hov ? "var(--ui-hover-bg)" : "transparent",
        color: hov ? "var(--ui-hover-text)" : undefined,
      }}
    >
      <span aria-hidden style={{ flex: "none", color: active ? "var(--ui-accent-primary)" : undefined }}>
        {active ? "◉" : "○"}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 600 }}>{option.label}</span>
        <span style={{ display: "block", fontSize: 11, opacity: 0.7, marginTop: 2, whiteSpace: "normal" }}>
          {option.when}
        </span>
      </span>
    </div>
  );
}

/** The drawer's group heading. The label is announced by the group, not read twice. */
function GroupHeading({ label, risk }: { label: string; risk?: boolean }) {
  return (
    <div
      aria-hidden
      style={{
        padding: "7px 11px 3px",
        fontFamily: "var(--ui-mono)",
        fontSize: 10.5,
        letterSpacing: 0.6,
        textTransform: "uppercase",
        color: risk ? "var(--ui-status-waiting)" : "var(--ui-text-dim)",
      }}
    >
      {label}
    </div>
  );
}

/**
 * The Composer's 🛡 button and its permission menu.
 *
 * Two layers, because they answer different questions. The presets answer
 * "which policy should this project have?" in one click and are what the menu
 * opens on; the fine-tune drawer answers "what exactly does this one allow?"
 * and is where the individual switches live. A user who never opens the drawer
 * is never asked to know what a package cache is.
 *
 * The master on/off is the menu's first row rather than a separate control:
 * the two are read together ("confined, and by what"), and a second chip would
 * have to render the same three-state colour.
 *
 * Everything stays editable while the sandbox is off (dimmed): permissions
 * persist independently of the flag, and a user may want to set them before
 * turning it on.
 *
 * `promptAvailable` is whether `ask` can raise its prompt in this session. It
 * cannot under agent mode, where approvals are bypassed and there is nobody to
 * ask — so `ask` and `deny` are the *same* policy there, and the drawer says so
 * instead of leaving a user to toggle between two states that do nothing.
 */
export function SandboxMenu({
  enabled,
  effective,
  permissions,
  promptAvailable,
  onSetEnabled,
  onSetPermissions,
}: {
  enabled: boolean;
  effective: boolean;
  permissions: SandboxPermissions;
  promptAvailable: boolean;
  onSetEnabled: (enabled: boolean) => void;
  onSetPermissions: (permissions: SandboxPermissions) => void;
}) {
  const [open, setOpen] = useState(false);
  // `null` = follow the config. A project saved with a hand-edited set opens
  // the drawer, so the menu explains itself instead of showing three cards
  // that are all unselected; once the user works the disclosure, their choice
  // wins and the drawer stops closing under them.
  const [fineChoice, setFineChoice] = useState<boolean | null>(null);
  const [hov, hovH] = useHover();
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const appearance = useThemeStore((s) => s.appearance);
  const palette = pillPalette(resolveUiThemeColors(appearance));

  const activePreset = PRESETS.find((p) => samePerms(p.perms, permissions))?.id ?? null;
  const fine = fineChoice ?? activePreset === null;

  // Close on outside click / Escape, like the mode menu.
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest("[data-sandbox-menu]")) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  // What the "+N" badge counts: the permissions that make this session wider
  // than the built-in default. Same population the startup note names.
  const widened =
    (permissions.network === "allow" ? 1 : 0) +
    SENSITIVE.filter((c) => permissions[c.key]).length;

  const background = hov
    ? "var(--ui-hover-bg)"
    : effective
      ? palette.success
      : enabled
        ? palette.warning
        : "var(--ui-control-surface)";
  const color = hov
    ? "var(--ui-hover-text)"
    : effective
      ? readableTextColor(palette.success)
      : enabled
        ? readableTextColor(palette.warning)
        : "var(--ui-text-secondary)";

  return (
    <div ref={ref} style={{ position: "relative", display: "flex", minWidth: 0 }} data-sandbox-menu>
      <Tooltip content={buttonTooltip(enabled, effective, permissions)} style={{ display: "grid", minWidth: 0, width: "100%" }}>
        <button
          ref={buttonRef}
          onClick={() => setOpen((p) => !p)}
          aria-label="sandbox permissions"
          aria-haspopup="menu"
          aria-expanded={open}
          {...hovH}
          style={{
            background,
            color,
            border: hov ? "1px solid var(--ui-hover-bg)" : "1px solid transparent",
            borderRadius: 4,
            padding: "6px 10px",
            cursor: "pointer",
            fontFamily: "var(--ui-mono)",
            fontSize: 12,
            width: "100%",
            minWidth: 0,
            boxSizing: "border-box",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {enabled ? `🛡 Sandbox${widened ? ` +${widened}` : ""}` : "🛡"}
        </button>
      </Tooltip>
      {open && (
        <MenuPopover
          anchor={buttonRef}
          align="end"
          placement="top"
          role="menu"
          ariaLabel="sandbox permissions"
          dataSandboxMenu
          style={{
            width: "34em",
            background: "var(--chrome-bg-surface)",
            border: "1px solid var(--chrome-border)",
            borderRadius: 6,
            overflow: "hidden",
            // The drawer made this tall enough to run off the top of the pane
            // on a short window. Capped here, scrolled in the drawer below, so
            // the presets and the master row can never scroll out of reach.
            display: "flex",
            flexDirection: "column",
            maxHeight: `min(${zoomVh(0.8)}, 42em)`,
          }}
        >
          <Row
            label={enabled ? "Sandbox on" : "Sandbox off"}
            hint={
              effective || !enabled
                ? undefined
                : `${sandboxBackendText()} — nothing below is enforced.`
            }
            checked={enabled}
            onToggle={() => onSetEnabled(!enabled)}
            strong
          />
          <div
            style={{
              opacity: enabled ? 1 : 0.55,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
            }}
          >
            <div
              role="group"
              aria-label="trust level"
              style={{ flex: "none", display: "grid", gap: 7, padding: 11 }}
            >
              {PRESETS.map((p) => (
                <PresetCard
                  key={p.id}
                  preset={p}
                  active={activePreset === p.id}
                  onPick={() => onSetPermissions({ ...p.perms })}
                />
              ))}
            </div>
            {activePreset === null && (
              <div
                style={{
                  flex: "none",
                  padding: "0 11px 9px",
                  fontFamily: "var(--ui-mono)",
                  fontSize: 11,
                  color: "var(--ui-text-muted)",
                  display: "flex",
                  gap: 7,
                  alignItems: "center",
                }}
              >
                <span
                  style={{ ...CHIP, color: "var(--ui-status-waiting)", borderColor: "var(--ui-status-waiting)" }}
                >
                  custom
                </span>
                These permissions don't match a preset.
              </div>
            )}
            <button
              role="menuitem"
              aria-expanded={fine}
              onMouseDown={keepFocus}
              onClick={() => setFineChoice(!fine)}
              style={{
                flex: "none",
                display: "flex",
                gap: 7,
                alignItems: "center",
                width: "100%",
                textAlign: "left",
                padding: "8px 11px",
                border: 0,
                borderTop: "1px solid var(--chrome-border)",
                background: "transparent",
                color: "var(--ui-text-secondary)",
                cursor: "pointer",
                fontFamily: "var(--ui-mono)",
                fontSize: 11.5,
              }}
            >
              <span aria-hidden>{fine ? "▾" : "▸"}</span>
              Fine-tune individual permissions
            </button>
            {fine && (
              <div style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto" }}>
                <div role="group" aria-label="everyday work">
                  <GroupHeading label="Everyday work" />
                  {EVERYDAY.map((c) => (
                    <CapabilityRow
                      key={c.key}
                      cap={c}
                      checked={permissions[c.key]}
                      onToggle={() =>
                        onSetPermissions({ ...permissions, [c.key]: !permissions[c.key] })
                      }
                    />
                  ))}
                </div>
                <div role="group" aria-label="sensitive permissions">
                  <GroupHeading label="Sensitive — off unless you ask for them" risk />
                  {SENSITIVE.map((c) => (
                    <CapabilityRow
                      key={c.key}
                      cap={c}
                      risky
                      checked={permissions[c.key]}
                      onToggle={() =>
                        onSetPermissions({ ...permissions, [c.key]: !permissions[c.key] })
                      }
                    />
                  ))}
                </div>
                <div role="group" aria-label="network access">
                  <GroupHeading label="Internet" />
                  {NET.map((n) => (
                    <NetworkOption
                      key={n.value}
                      option={n}
                      active={permissions.network === n.value}
                      onPick={() => onSetPermissions({ ...permissions, network: n.value })}
                    />
                  ))}
                  {!promptAvailable && permissions.network === "ask" && (
                    <div
                      style={{
                        padding: "7px 11px",
                        fontFamily: "var(--ui-mono)",
                        fontSize: 11,
                        color: "var(--ui-status-waiting)",
                        whiteSpace: "normal",
                        background: "color-mix(in srgb, var(--ui-status-waiting) 8%, transparent)",
                        borderTop: "1px solid var(--ui-status-waiting)",
                      }}
                    >
                      Agent mode leaves no prompt to answer, so Ask behaves as Never. Pick
                      "Always allow" to grant egress.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <div
            style={{
              flex: "none",
              padding: "6px 10px",
              fontSize: 11,
              color: "var(--ui-text-secondary)",
              borderTop: "1px solid var(--chrome-border)",
            }}
          >
            {enabled
              ? "Applies to shell commands while the sandbox is on. Saved for this project."
              : "Sandbox is off — these are saved for when you turn it back on."}
          </div>
        </MenuPopover>
      )}
    </div>
  );
}

