// Typed command wrappers (provider_panel_scopes). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome, ProviderSettings } from "../../types";

// module: scopes — rejects with CommandError
export async function applyCompactProvider(sessionId: string, cwd: string, serverUrl: string, model: string, autocompactThreshold: number | null, pruneFloor: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_compact_provider", { sessionId, cwd, serverUrl, model, autocompactThreshold, pruneFloor });
}

// module: scopes — rejects with CommandError
export async function applyFallbackProvider(sessionId: string, cwd: string, serverUrl: string, model: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_fallback_provider", { sessionId, cwd, serverUrl, model });
}

// module: scopes — rejects with CommandError
export async function applySecondaryFallbackProvider(sessionId: string, cwd: string, serverUrl: string, model: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_secondary_fallback_provider", { sessionId, cwd, serverUrl, model });
}

// module: scopes — rejects with CommandError
export async function applySubagentProvider(sessionId: string, cwd: string, serverUrl: string, model: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_subagent_provider", { sessionId, cwd, serverUrl, model });
}

// module: scopes — rejects with CommandError
export async function applyVisionProxyProvider(sessionId: string, cwd: string, serverUrl: string, model: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_vision_proxy_provider", { sessionId, cwd, serverUrl, model });
}

// module: scopes — rejects with CommandError
export async function getCompactSettings(cwd: string): Promise<ProviderSettings> {
  return invoke<ProviderSettings>("get_compact_settings", { cwd });
}

// module: scopes — rejects with CommandError
export async function getFallbackSettings(cwd: string): Promise<ProviderSettings> {
  return invoke<ProviderSettings>("get_fallback_settings", { cwd });
}

// module: scopes — rejects with CommandError
export async function getSecondaryFallbackSettings(cwd: string): Promise<ProviderSettings> {
  return invoke<ProviderSettings>("get_secondary_fallback_settings", { cwd });
}

// module: scopes — rejects with CommandError
export async function getSubagentSettings(cwd: string): Promise<ProviderSettings> {
  return invoke<ProviderSettings>("get_subagent_settings", { cwd });
}

// module: scopes — rejects with CommandError
export async function getVisionProxySettings(cwd: string): Promise<ProviderSettings> {
  return invoke<ProviderSettings>("get_vision_proxy_settings", { cwd });
}

