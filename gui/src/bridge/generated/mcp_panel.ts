// Typed command wrappers (mcp_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { CommandOutcome, McpServerDto } from "../../types";

// module: integrations — rejects with CommandError
export async function addMcpServer(name: string, command: string, args: string[], env: Record<string, string>): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("add_mcp_server", { name, command, args, env });
}

// module: integrations — rejects with CommandError
export async function listMcpServers(): Promise<McpServerDto[]> {
  return invoke<McpServerDto[]>("list_mcp_servers");
}

// module: integrations — rejects with CommandError
export async function queryMcpStatus(sessionId: string): Promise<void> {
  return invoke<void>("query_mcp_status", { sessionId });
}

// module: integrations — rejects with CommandError
export async function removeMcpServer(sessionId: string, name: string): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("remove_mcp_server", { sessionId, name });
}

// module: integrations — rejects with CommandError
export async function setMcpEnabled(sessionId: string, name: string, enabled: boolean): Promise<CommandOutcome> {
  return invoke<CommandOutcome>("set_mcp_enabled", { sessionId, name, enabled });
}

