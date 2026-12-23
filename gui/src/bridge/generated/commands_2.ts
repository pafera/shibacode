// Typed command wrappers (commands_2). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { PtyStatus, SandboxPermissions, SandboxState, SessionInfo, ViewMessage } from "../../types";

// module: sessions — rejects with CommandError
export async function loadSession(path: string): Promise<ViewMessage[]> {
  return invoke<ViewMessage[]>("load_session", { path });
}

// module: agent — rejects with CommandError
export async function newSession(cwd: string): Promise<string> {
  return invoke<string>("new_session", { cwd });
}

// module: agent — rejects with CommandError
export async function openSession(path: string): Promise<string> {
  return invoke<string>("open_session", { path });
}

// module: pty — rejects with CommandError
export async function ptyStatus(sessionId: number): Promise<PtyStatus> {
  return invoke<PtyStatus>("pty_status", { sessionId });
}

// module: sessions — rejects with CommandError
export async function readErrorLog(sessionId: string): Promise<string> {
  return invoke<string>("read_error_log", { sessionId });
}

// module: rules — rejects with CommandError
export async function removeApprovedDirectory(cwd: string): Promise<void> {
  return invoke<void>("remove_approved_directory", { cwd });
}

// module: rules — rejects with CommandError
export async function removeApprovedFile(cwd: string, path: string): Promise<void> {
  return invoke<void>("remove_approved_file", { cwd, path });
}

// module: rules — rejects with CommandError
export async function removeApprovedSubdirectory(cwd: string, path: string): Promise<void> {
  return invoke<void>("remove_approved_subdirectory", { cwd, path });
}

// module: rules — rejects with CommandError
export async function removeBashAllowPattern(cwd: string, pattern: string): Promise<void> {
  return invoke<void>("remove_bash_allow_pattern", { cwd, pattern });
}

// module: rules — rejects with CommandError
export async function removeBashDenyPattern(cwd: string, pattern: string): Promise<void> {
  return invoke<void>("remove_bash_deny_pattern", { cwd, pattern });
}

// module: rules — rejects with CommandError
export async function removeFileAllowPattern(cwd: string, pattern: string): Promise<void> {
  return invoke<void>("remove_file_allow_pattern", { cwd, pattern });
}

// module: rules — rejects with CommandError
export async function removeFileDenyPattern(cwd: string, pattern: string): Promise<void> {
  return invoke<void>("remove_file_deny_pattern", { cwd, pattern });
}

// module: pty — rejects with CommandError
export async function resizePty(sessionId: number, cols: number, rows: number): Promise<void> {
  return invoke<void>("resize_pty", { sessionId, cols, rows });
}

// module: modes — rejects with CommandError
export async function sandboxState(sessionId: string): Promise<SandboxState> {
  return invoke<SandboxState>("sandbox_state", { sessionId });
}

// module: sessions — rejects with CommandError
export async function saveGlobalPrompt(title: string, text: string): Promise<number> {
  return invoke<number>("save_global_prompt", { title, text });
}

// module: sessions — rejects with CommandError
export async function saveUserPromptDelta(cwd: string, text: string): Promise<void> {
  return invoke<void>("save_user_prompt_delta", { cwd, text });
}

// module: sessions — rejects with CommandError
export async function searchRecentSessions(query: string, limit: number): Promise<SessionInfo[]> {
  return invoke<SessionInfo[]>("search_recent_sessions", { query, limit });
}

// module: sessions — rejects with CommandError
export async function searchSessions(cwd: string, query: string): Promise<SessionInfo[]> {
  return invoke<SessionInfo[]>("search_sessions", { cwd, query });
}

// module: agent — rejects with CommandError
export async function sendMessage(sessionId: string, text: string, image: string | null): Promise<void> {
  return invoke<void>("send_message", { sessionId, text, image });
}

// module: modes — rejects with CommandError
export async function setAgentMode(sessionId: string, enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_agent_mode", { sessionId, enabled });
}

// module: modes — rejects with CommandError
export async function setAutoApproveMode(sessionId: string, enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_auto_approve_mode", { sessionId, enabled });
}

// module: modes — rejects with CommandError
export async function setPlanMode(sessionId: string, enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_plan_mode", { sessionId, enabled });
}

// module: modes — rejects with CommandError
export async function setSandboxMode(sessionId: string, enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_sandbox_mode", { sessionId, enabled });
}

// module: modes — rejects with CommandError
export async function setSandboxPermissions(sessionId: string, permissions: SandboxPermissions): Promise<SandboxPermissions> {
  return invoke<SandboxPermissions>("set_sandbox_permissions", { sessionId, permissions });
}

// module: pty — rejects with CommandError
export async function spawnShell(cwd: string): Promise<number> {
  return invoke<number>("spawn_shell", { cwd });
}

// module: modes — rejects with CommandError
export async function toggleAgentMode(sessionId: string): Promise<boolean> {
  return invoke<boolean>("toggle_agent_mode", { sessionId });
}

// module: pty — rejects with CommandError
export async function writePty(sessionId: number, data: number[]): Promise<void> {
  return invoke<void>("write_pty", { sessionId, data });
}

