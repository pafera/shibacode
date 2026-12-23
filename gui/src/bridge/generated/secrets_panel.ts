// Typed command wrappers (secrets_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { SecretDto } from "../../types";

// module: integrations — rejects with CommandError
export async function deleteSecret(cwd: string, name: string): Promise<boolean> {
  return invoke<boolean>("delete_secret", { cwd, name });
}

// module: integrations
export async function listSecrets(cwd: string): Promise<SecretDto[]> {
  return invoke<SecretDto[]>("list_secrets", { cwd });
}

// module: integrations — rejects with CommandError
export async function revokeGrant(cwd: string, name: string): Promise<boolean> {
  return invoke<boolean>("revoke_grant", { cwd, name });
}

// module: integrations — rejects with CommandError
export async function saveGrant(cwd: string, name: string, program: string | null, hosts: string[], mode: string, upstream: string | null, var_: string | null, inject: string | null, clearProxy: boolean): Promise<void> {
  return invoke<void>("save_grant", { cwd, name, program, hosts, mode, upstream, var: var_, inject, clearProxy });
}

// module: integrations — rejects with CommandError
export async function saveSecret(name: string, value: string): Promise<void> {
  return invoke<void>("save_secret", { name, value });
}

