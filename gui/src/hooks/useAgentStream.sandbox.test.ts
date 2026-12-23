import { liveReducer, internalReducer, emptyLive } from "./useAgentStream";
import type { InternalAction } from "./useAgentStream";
import { DEFAULT_SANDBOX_PERMISSIONS, type SandboxPermissions } from "../types";

// Sandbox mode is the GUI's only *orthogonal* mode — it composes with
// plan/auto-approve/agent rather than replacing them — and the only one whose
// indicator must distinguish "requested" from "enforced". Both properties are
// easy to regress into the simpler shape, so they are pinned here.
describe("liveReducer sandbox_mode_changed", () => {
  it("records both the flag and what the host can enforce", () => {
    const s = liveReducer(emptyLive(), {
      kind: "sandbox_mode_changed",
      enabled: true,
      effective: true,
      permissions: DEFAULT_SANDBOX_PERMISSIONS,
    });
    expect(s.sandboxMode).toBe(true);
    expect(s.sandboxEffective).toBe(true);
    expect(s.sandboxAvailable).toBe(true);
    // No log line on the ordinary path: `/sandbox` prints its own, and the
    // chip's colour is the feedback for a click.
    expect(s.finalized).toHaveLength(0);
  });

  it("says so out loud when the mode is on but nothing is confined", () => {
    const s = liveReducer(emptyLive(), {
      kind: "sandbox_mode_changed",
      enabled: true,
      effective: false,
      permissions: DEFAULT_SANDBOX_PERMISSIONS,
    });
    expect(s.sandboxMode).toBe(true);
    expect(s.sandboxEffective).toBe(false);
    // This is the one state with no pill (the pill renders `effective`), so
    // silence here would make an unenforced "on" indistinguishable from "off".
    expect(s.finalized).toHaveLength(1);
    expect(s.finalized[0]).toMatchObject({ kind: "system" });
    expect((s.finalized[0] as { text: string }).text).toContain("unconfined");
  });

  it("keeps known host capability across a disable", () => {
    let s = liveReducer(emptyLive(), {
      kind: "sandbox_mode_changed",
      enabled: true,
      effective: true,
      permissions: DEFAULT_SANDBOX_PERMISSIONS,
    });
    s = liveReducer(s, {
      kind: "sandbox_mode_changed",
      enabled: false,
      effective: false,
      permissions: DEFAULT_SANDBOX_PERMISSIONS,
    });
    expect(s.sandboxMode).toBe(false);
    expect(s.sandboxEffective).toBe(false);
    // `effective: false` on a disable says nothing about the host — forgetting
    // capability here would make the *next* enable paint amber before the
    // confirming event lands.
    expect(s.sandboxAvailable).toBe(true);
  });

  it("does not touch the other three modes", () => {
    let s = liveReducer(emptyLive(), { kind: "plan_mode_changed", enabled: true });
    s = liveReducer(s, { kind: "auto_approve_mode_changed", enabled: true });
    s = liveReducer(s, {
      kind: "sandbox_mode_changed",
      enabled: true,
      effective: true,
      permissions: DEFAULT_SANDBOX_PERMISSIONS,
    });
    // Sandbox composes rather than excludes. A refactor that folded it into the
    // 4-way mode selector would have to clear one of these to pass.
    expect(s.planMode).toBe(true);
    expect(s.autoApproveMode).toBe(true);
    expect(s.sandboxMode).toBe(true);
  });
});

describe("internalReducer __set_sandbox_mode__", () => {  // The optimistic/seed path takes host capability and derives `effective`
  // itself, so no call site can light the indicator over a host that cannot
  // enforce anything.
  it("derives effective from availability, not from the requested flag", () => {
    const s = internalReducer(emptyLive(), {
      kind: "__set_sandbox_mode__",
      enabled: true,
      available: false,
    } as InternalAction);
    expect(s.sandboxMode).toBe(true);
    expect(s.sandboxAvailable).toBe(false);
    expect(s.sandboxEffective).toBe(false);
  });

  it("seeds a session that opened already confined", () => {
    const s = internalReducer(emptyLive(), {
      kind: "__set_sandbox_mode__",
      enabled: true,
      available: true,
    } as InternalAction);
    expect(s.sandboxEffective).toBe(true);
  });
});

describe("sandbox permissions", () => {
  const denied: SandboxPermissions = {
    ...DEFAULT_SANDBOX_PERMISSIONS,
    network: "deny",
    credential_read: true,
  };

  it("takes the set from the same event that carries the flag", () => {
    const s = liveReducer(emptyLive(), {
      kind: "sandbox_mode_changed",
      enabled: true,
      effective: true,
      permissions: denied,
    });
    // One commit point for both, so the menu can never describe a different
    // session than the indicator does.
    expect(s.sandboxPermissions).toEqual(denied);
  });

  it("optimistically flips a permission without touching the flag", () => {
    const s = internalReducer(emptyLive(), {
      kind: "__set_sandbox_permissions__",
      permissions: { ...DEFAULT_SANDBOX_PERMISSIONS, project_write: false },
    } as InternalAction);
    expect(s.sandboxPermissions.project_write).toBe(false);
    expect(s.sandboxMode).toBe(false);
  });

  it("seeds the set from sandbox_state alongside the flag", () => {
    const s = internalReducer(emptyLive(), {
      kind: "__set_sandbox_mode__",
      enabled: true,
      available: true,
      permissions: denied,
    } as InternalAction);
    expect(s.sandboxPermissions).toEqual(denied);
  });

  it("keeps the known set when a seed omits it", () => {
    // The toggle path has no set to hand over; forgetting one there would make
    // a mode flip silently reset the menu to the built-in defaults.
    let s = internalReducer(emptyLive(), {
      kind: "__set_sandbox_permissions__",
      permissions: { ...DEFAULT_SANDBOX_PERMISSIONS, temp_write: false },
    } as InternalAction);
    s = internalReducer(s, {
      kind: "__set_sandbox_mode__",
      enabled: true,
      available: true,
    } as InternalAction);
    expect(s.sandboxPermissions.temp_write).toBe(false);
  });
});
