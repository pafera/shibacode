// Typed command wrappers (commands). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { AttachedSession, PaginatedSessions, Project, SavedPrompt, SessionInfo, UserPromptEntry } from "../../types";

// module: rules — rejects with CommandError
export async function addApprovedDirectory(cwd: string): Promise<void> {
  return invoke<void>("add_approved_directory", { cwd });
}

// module: rules — rejects with CommandError
export async function addApprovedFile(cwd: string, path: string): Promise<void> {
  return invoke<void>("add_approved_file", { cwd, path });
}

// module: rules — rejects with CommandError
export async function addApprovedSubdirectory(cwd: string, path: string): Promise<void> {
  return invoke<void>("add_approved_subdirectory", { cwd, path });
}

// module: rules — rejects with CommandError
export async function addBashAllowPattern(cwd: string, pattern: string): Promise<void> {
  return invoke<void>("add_bash_allow_pattern", { cwd, pattern });
}

// module: rules — rejects with CommandError
export async function addBashDenyPattern(cwd: string, pattern: string): Promise<void> {
  return invoke<void>("add_bash_deny_pattern", { cwd, pattern });
}

// module: rules — rejects with CommandError
export async function addFileAllowPattern(cwd: string, pattern: string): Promise<void> {
  return invoke<void>("add_file_allow_pattern", { cwd, pattern });
}

// module: rules — rejects with CommandError
export async function addFileDenyPattern(cwd: string, pattern: string): Promise<void> {
  return invoke<void>("add_file_deny_pattern", { cwd, pattern });
}

// module: agent — rejects with CommandError
export async function approveTool(sessionId: string, decision: string, edited: string | null, hunks: boolean[][] | null, requestId: string | null): Promise<void> {
  return invoke<void>("approve_tool", { sessionId, decision, edited, hunks, requestId });
}

// module: window — rejects with CommandError
export async function bringWindowToFront(): Promise<void> {
  return invoke<void>("bring_window_to_front");
}

// module: agent — rejects with CommandError
export async function cancelTurn(sessionId: string): Promise<boolean> {
  return invoke<boolean>("cancel_turn", { sessionId });
}

// module: agent — rejects with CommandError
export async function closeSession(sessionId: string): Promise<void> {
  return invoke<void>("close_session", { sessionId });
}

// module: pty — rejects with CommandError
export async function closeTerminal(sessionId: number): Promise<void> {
  return invoke<void>("close_terminal", { sessionId });
}

// module: sessions — rejects with CommandError
export async function deleteGlobalPrompt(index: number): Promise<void> {
  return invoke<void>("delete_global_prompt", { index });
}

// module: sessions — rejects with CommandError
export async function deleteSessions(paths: string[]): Promise<string[]> {
  return invoke<string[]>("delete_sessions", { paths });
}

// module: sessions — rejects with CommandError
export async function getSessionInfo(sessionId: string): Promise<SessionInfo> {
  return invoke<SessionInfo>("get_session_info", { sessionId });
}

// module: agent — rejects with CommandError
export async function attachSession(path: string | null, sessionId: string | null): Promise<AttachedSession | null> {
  return invoke<AttachedSession | null>("attach_session", { path, sessionId });
}

// module: agent — rejects with CommandError
export async function isTurnActive(sessionId: string): Promise<boolean> {
  return invoke<boolean>("is_turn_active", { sessionId });
}

// module: rules — rejects with CommandError
export async function listApprovedDirectories(): Promise<string[]> {
  return invoke<string[]>("list_approved_directories");
}

// module: rules — rejects with CommandError
export async function listApprovedFiles(cwd: string): Promise<string[]> {
  return invoke<string[]>("list_approved_files", { cwd });
}

// module: rules — rejects with CommandError
export async function listApprovedSubdirectories(cwd: string): Promise<string[]> {
  return invoke<string[]>("list_approved_subdirectories", { cwd });
}

// module: rules — rejects with CommandError
export async function listBashAllowPatterns(cwd: string): Promise<string[]> {
  return invoke<string[]>("list_bash_allow_patterns", { cwd });
}

// module: rules — rejects with CommandError
export async function listBashDenyPatterns(cwd: string): Promise<string[]> {
  return invoke<string[]>("list_bash_deny_patterns", { cwd });
}

// module: rules — rejects with CommandError
export async function listFileAllowPatterns(cwd: string): Promise<string[]> {
  return invoke<string[]>("list_file_allow_patterns", { cwd });
}

// module: rules — rejects with CommandError
export async function listFileDenyPatterns(cwd: string): Promise<string[]> {
  return invoke<string[]>("list_file_deny_patterns", { cwd });
}

// module: sessions — rejects with CommandError
export async function listGlobalPrompts(): Promise<SavedPrompt[]> {
  return invoke<SavedPrompt[]>("list_global_prompts");
}

// module: sessions — rejects with CommandError
export async function listProjects(): Promise<Project[]> {
  return invoke<Project[]>("list_projects");
}

// module: sessions — rejects with CommandError
export async function listRecentSessions(limit: number): Promise<SessionInfo[]> {
  return invoke<SessionInfo[]>("list_recent_sessions", { limit });
}

// module: sessions — rejects with CommandError
export async function listSessionsPaginated(cwd: string, limit: number, offset: number): Promise<PaginatedSessions> {
  return invoke<PaginatedSessions>("list_sessions_paginated", { cwd, limit, offset });
}

// module: sessions — rejects with CommandError
export async function listUserPrompts(cwd: string): Promise<UserPromptEntry[]> {
  return invoke<UserPromptEntry[]>("list_user_prompts", { cwd });
}

