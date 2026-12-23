import { useEffect, useState } from "react";
import { deleteSecret, listSecrets, revokeGrant, saveGrant, saveSecret } from "../bridge/commands";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { fmtInvokeError } from "../lib/invokeError";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { Tooltip } from "./Tooltip";
import { useEscapeClose } from "../hooks/useEscapeClose";

import type { SecretDto } from "../types";

// SecretDto (types.ts) is the wire type; this alias is kept so the rest of
// this file (and its tests) can keep naming it SecretRow.
export type SecretRow = SecretDto;

type Draft = {
  name: string;
  value: string;
  program: string;
  hosts: string;
  mode: "ask" | "session" | "always";
  /** Proxy fields: all three or none — blank means grant is written without a proxy. */
  proxyUpstream: string;
  proxyVar: string;
  proxyInject: string;
  /** true while editing: sends `clearProxy: true` so the backend clears the binding
   *  in place (all-blank fields alone mean "preserve"). */
  clearProxy: boolean;
  /** true when editing an existing row: name is fixed, value box may stay blank to keep it. */
  editing: boolean;
};

const EMPTY: Draft = {
  name: "", value: "", program: "", hosts: "", mode: "ask",
  proxyUpstream: "", proxyVar: "", proxyInject: "", clearProxy: false, editing: false,
};

export function SecretsModal({ cwd, onClose }: { cwd: string; onClose: () => void }) {
  const containerRef = useFocusTrap(true);
  const [rows, setRows] = useState<SecretRow[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  function refresh() {
    setLoading(true);
    listSecrets(cwd)
      .then(setRows)
      .catch((e) => setError(fmtInvokeError(e)))
      .finally(() => setLoading(false));
  }

  useEffect(refresh, [cwd]);

  // Enter isn't bound here: `data-autofocus` focuses the Close button, and the browser activates it on Enter.
  useEscapeClose(true, onClose);

  async function save() {
    if (!draft) return;
    setError(null);
    const proxy = {
      upstream: draft.proxyUpstream.trim(),
      var: draft.proxyVar.trim(),
      inject: draft.proxyInject.trim(),
    };
    // All three proxy fields or none — a half-filled binding must error, not silently
    // write as no-proxy, matching the CLI. Disabled/blank while clearing, so this can't fire then.
    const anyProxy = proxy.upstream || proxy.var || proxy.inject;
    const hasProxy = proxy.upstream && proxy.var && proxy.inject;
    if (anyProxy && !hasProxy) {
      setError("proxy upstream, var and inject must be given together");
      return;
    }
    try {
      // Store the value before the grant, so a grant is never written for a name the
      // vault lacks (reverse order risks a "no such secret" row if the 2nd call fails).
      if (draft.value.trim()) {
        await saveSecret(draft.name.trim(), draft.value);
      }
      // Omit proxy keys unless all three are filled (Option<String> args: absent = None
      // = no proxy; partial would be a half-written binding). clearProxy always sent.
      const useProxy = hasProxy && !draft.clearProxy;
      await saveGrant(
        cwd,
        draft.name.trim(),
        draft.program.trim() || null,
        draft.hosts.split(",").map((h) => h.trim()).filter(Boolean),
        draft.mode,
        useProxy ? proxy.upstream : null,
        useProxy ? proxy.var : null,
        useProxy ? proxy.inject : null,
        draft.clearProxy,
      );
      // Drop the plaintext credential from state now; it's never read back.
      setDraft(null);
      refresh();
    } catch (e) {
      setError(fmtInvokeError(e));
    }
  }

  // Drops this project's grant, leaves the value in the vault. Distinct from `remove`
  // (deletes outright) — a grant creatable but not withdrawable is a one-way affordance.
  async function revoke(name: string) {
    setError(null);
    try {
      await revokeGrant(cwd, name);
      refresh();
    } catch (e) {
      setError(fmtInvokeError(e));
    }
  }

  async function remove(name: string) {
    setError(null);
    try {
      await deleteSecret(cwd, name);
      setConfirmDelete(null);
      refresh();
    } catch (e) {
      setError(fmtInvokeError(e));
    }
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Secrets"
      style={{
        position: "fixed", inset: 0, zIndex: 1000, display: "flex",
        alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.6)",
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        style={{
          ...dialogPanel("85%", "95%"),
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--ui-control-surface)",
          borderRadius: 6, padding: "20px 24px", width: "92%",
          fontFamily: "var(--ui-mono)", color: "var(--ui-text-secondary)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <div style={{ fontSize: 13, fontWeight: "bold", color: "var(--ui-accent-selected)" }}>
            Secrets
          </div>
          <DialogButton onClick={() => setDraft({ ...EMPTY })} bg="var(--ui-control-surface)"
                        style={{ padding: "2px 8px" }}>
            + Add
          </DialogButton>
        </div>
        <div style={{ flexShrink: 0, fontSize: 11, color: "var(--ui-text-muted)", marginBottom: 12 }}>
          Values are never shown here, never sent to the model, and stripped from command
          output before the model reads it. A secret is unreachable by the agent until this
          project grants it.
        </div>

        {error && (
          <div style={{ flexShrink: 0, fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8 }}>{error}</div>
        )}

        <div style={{ ...dialogBody() }}>
        {loading ? (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>Loading…</div>
        ) : rows.length === 0 ? (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>
            No secrets stored. Add one, then grant it to this project.
          </div>
        ) : (
          <div style={{ marginBottom: 12 }}>
            {rows.map((r) => (
              <div key={r.name} style={{
                display: "flex", alignItems: "center", justifyContent: "space-between",
                gap: 8, padding: "8px", borderBottom: "1px solid var(--ui-control-surface)",
                fontSize: 12,
              }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: "var(--ui-accent-primary)" }}>
                    {r.name}
                    {r.plaintext && (
                      <Tooltip content="No system keyring was reachable, so this value is in config.toml (mode 0600).">
                        <span style={{ marginLeft: 8, fontSize: 10, color: "var(--ui-status-warn)" }}>
                          plaintext
                        </span>
                      </Tooltip>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--ui-text-muted)" }}>
                    {r.granted
                      ? `${r.program ?? "any program"} · ${r.hosts.length ? r.hosts.join(", ") : "any host"} · ${r.mode}`
                        + ((r.mcp_servers ?? []).length ? ` · mcp: ${(r.mcp_servers ?? []).join(", ")}` : "")
                        + (r.proxy ? ` · proxy ${r.proxy.upstream}` : "")
                      : "not granted in this project — the agent cannot use it"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <DialogButton
                    onClick={() => setDraft({
                      name: r.name, value: "", program: r.program ?? "",
                      hosts: r.hosts.join(", "), mode: r.mode,
                      // Pre-fill so an edit shows an existing (e.g. CLI-created) proxy.
                      proxyUpstream: r.proxy?.upstream ?? "",
                      proxyVar: r.proxy?.var ?? "",
                      proxyInject: r.proxy?.inject ?? "",
                      clearProxy: false,
                      editing: true,
                    })}
                    bg="var(--ui-control-surface)" style={{ padding: "2px 8px" }}
                  >
                    Edit
                  </DialogButton>
                  {r.granted && (
                    <DialogButton
                      onClick={() => revoke(r.name)}
                      title="Stop this project using the secret; keep it in the vault"
                      bg="var(--ui-control-surface)"
                      style={{ padding: "2px 8px", whiteSpace: "nowrap" }}
                    >
                      Revoke here
                    </DialogButton>
                  )}
                  <DialogButton onClick={() => setConfirmDelete(r.name)} bg="var(--ui-danger-bg)"
                                style={{ padding: "2px 8px" }}>
                    ❌ Delete
                  </DialogButton>
                </div>
              </div>
            ))}
          </div>
        )}

        {confirmDelete && (
          <div style={{ fontSize: 12, marginBottom: 12 }}>
            Delete <b>{confirmDelete}</b> from the vault and revoke its grant here?
            <DialogButton onClick={() => remove(confirmDelete)} bg="var(--ui-danger-bg)"
                          style={{ padding: "2px 8px", marginLeft: 8 }}>Delete</DialogButton>
            <DialogButton onClick={() => setConfirmDelete(null)} bg="var(--ui-control-surface)"
                          style={{ padding: "2px 8px", marginLeft: 6 }}>Cancel</DialogButton>
          </div>
        )}

        {draft && (
          <div style={{ borderTop: "1px solid var(--ui-control-surface)", paddingTop: 12 }}>
            <input
              aria-label="secret name" placeholder="STRIPE_KEY" value={draft.name}
              disabled={draft.editing}
              onChange={(e) => setDraft({ ...draft, name: e.target.value.toUpperCase() })}
              style={inputStyle}
            />
            <input
              aria-label="secret value" type="password" autoComplete="off" spellCheck={false}
              placeholder={draft.editing ? "leave blank to keep the stored value" : "paste the credential"}
              value={draft.value}
              onChange={(e) => setDraft({ ...draft, value: e.target.value })}
              style={inputStyle}
            />
            <input
              aria-label="allowed program" placeholder="curl (blank = any program)"
              value={draft.program}
              onChange={(e) => setDraft({ ...draft, program: e.target.value })}
              style={inputStyle}
            />
            <input
              aria-label="allowed hosts" placeholder="api.stripe.com, api.example.com (blank = any host)"
              value={draft.hosts}
              onChange={(e) => setDraft({ ...draft, hosts: e.target.value })}
              style={inputStyle}
            />
            <input
              aria-label="proxy upstream" placeholder="https://api.stripe.com (blank = no proxy)"
              value={draft.proxyUpstream} disabled={draft.clearProxy}
              onChange={(e) => setDraft({ ...draft, proxyUpstream: e.target.value })}
              style={inputStyle}
            />
            <input
              aria-label="proxy env var" placeholder="STRIPE_BASE (env var holding the proxy base URL)"
              value={draft.proxyVar} disabled={draft.clearProxy}
              onChange={(e) => setDraft({ ...draft, proxyVar: e.target.value })}
              style={inputStyle}
            />
            <input
              aria-label="proxy inject" placeholder="bearer | basic_token | header:<name> | query:<name>"
              value={draft.proxyInject} disabled={draft.clearProxy}
              onChange={(e) => setDraft({ ...draft, proxyInject: e.target.value })}
              style={inputStyle}
            />
            {draft.editing && (
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, marginBottom: 6 }}>
                <input
                  type="checkbox" aria-label="remove proxy binding"
                  checked={draft.clearProxy}
                  onChange={(e) => setDraft({ ...draft, clearProxy: e.target.checked })}
                />
                remove the proxy binding
              </label>
            )}
            <select
              aria-label="prompt mode" value={draft.mode}
              onChange={(e) => setDraft({ ...draft, mode: e.target.value as Draft["mode"] })}
              style={inputStyle}
            >
              <option value="ask">ask every time</option>
              <option value="session">ask once per session</option>
              <option value="always">never ask (unattended runs)</option>
            </select>
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <DialogButton onClick={save} bg="var(--ui-accent-primary)" style={{ padding: "2px 10px" }}>
                Save
              </DialogButton>
              <DialogButton onClick={() => setDraft(null)} bg="var(--ui-control-surface)"
                            style={{ padding: "2px 10px" }}>
                Cancel
              </DialogButton>
            </div>
          </div>
        )}
        </div>

        <div style={{ flexShrink: 0, marginTop: 14, display: "flex", justifyContent: "flex-end" }}>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)" autoFocus
                        style={{ padding: "2px 12px" }}>
            Close
          </DialogButton>
        </div>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  display: "block", width: "100%", marginBottom: 6, padding: "6px 8px",
  background: "var(--ui-control-surface)", color: "var(--ui-text-primary)",
  border: "1px solid var(--ui-control-surface)", borderRadius: 4,
  fontFamily: "var(--ui-mono)", fontSize: 12,
};