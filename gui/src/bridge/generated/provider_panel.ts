// Typed command wrappers (provider_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome, DeepSeekPeakStatus, ModelDto, ModelEndpointDto, ProviderDto, ProviderSettings, RecentModelPairDto } from "../../types";

// module: providers — rejects with CommandError
export async function applyProvider(sessionId: string, cwd: string, serverUrl: string, model: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("apply_provider", { sessionId, cwd, serverUrl, model });
}

// module: providers
export async function deepseekPeakStatus(serverUrl: string): Promise<DeepSeekPeakStatus> {
  return invoke<DeepSeekPeakStatus>("deepseek_peak_status", { serverUrl });
}

// module: providers — rejects with CommandError
export async function getProviderSettings(cwd: string): Promise<ProviderSettings> {
  return invoke<ProviderSettings>("get_provider_settings", { cwd });
}

// module: providers
export async function listAllowedProviders(serverUrl: string, models: string[]): Promise<Record<string, string[]>> {
  return invoke<Record<string, string[]>>("list_allowed_providers", { serverUrl, models });
}

// module: providers — rejects with CommandError
export async function listModelEndpoints(serverUrl: string, model: string): Promise<ModelEndpointDto[]> {
  return invoke<ModelEndpointDto[]>("list_model_endpoints", { serverUrl, model });
}

// module: providers — rejects with CommandError
export async function listModels(serverUrl: string): Promise<ModelDto[]> {
  return invoke<ModelDto[]>("list_models", { serverUrl });
}

// module: providers
export async function listProviders(): Promise<ProviderDto[]> {
  return invoke<ProviderDto[]>("list_providers");
}

// module: providers
export async function listRecentModelPairs(): Promise<RecentModelPairDto[]> {
  return invoke<RecentModelPairDto[]>("list_recent_model_pairs");
}

// module: providers
export async function providerIsGateway(serverUrl: string): Promise<boolean> {
  return invoke<boolean>("provider_is_gateway", { serverUrl });
}

// module: providers
export async function providerNeedsKey(serverUrl: string): Promise<boolean> {
  return invoke<boolean>("provider_needs_key", { serverUrl });
}

// module: providers
export async function providerRegion(serverUrl: string): Promise<string | null> {
  return invoke<string | null>("provider_region", { serverUrl });
}

// module: providers
export async function providerSetupNeeded(): Promise<boolean> {
  return invoke<boolean>("provider_setup_needed");
}

// module: providers — rejects with CommandError
export async function setAllowedProviders(sessionId: string | null, serverUrl: string, model: string, allowed: string[] | null): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("set_allowed_providers", { sessionId, serverUrl, model, allowed });
}

// module: providers — rejects with CommandError
export async function setApiKey(serverUrl: string, key: string): Promise<void> {
  return invoke<void>("set_api_key", { serverUrl, key });
}

