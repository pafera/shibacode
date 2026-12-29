// Typed command wrappers (peer_dialog). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { PeerNearby, PeerState } from "../../types";

// module: peers — rejects with String
export async function getPeerState(sessionId: string): Promise<PeerState> {
  return invoke<PeerState>("get_peer_state", { sessionId });
}

// module: peers — rejects with String
export async function listVisiblePeers(): Promise<PeerNearby[]> {
  return invoke<PeerNearby[]>("list_visible_peers", {});
}

// module: peers — rejects with String
export async function showPeer(sessionId: string, name: string): Promise<void> {
  return invoke<void>("show_peer", { sessionId, name });
}

// module: peers — rejects with String
export async function hidePeer(sessionId: string): Promise<void> {
  return invoke<void>("hide_peer", { sessionId });
}

// module: peers — rejects with String
export async function listenPeer(sessionId: string, count: number): Promise<string[]> {
  return invoke<string[]>("listen_peer", { sessionId, count });
}

// module: peers — rejects with String
export async function unlistenPeer(sessionId: string): Promise<void> {
  return invoke<void>("unlisten_peer", { sessionId });
}

// module: peers — rejects with String
export async function connectPeer(sessionId: string, target: string, auto: boolean): Promise<string> {
  return invoke<string>("connect_peer", { sessionId, target, auto });
}

// module: peers — rejects with String
export async function disconnectPeer(sessionId: string, name: string): Promise<void> {
  return invoke<void>("disconnect_peer", { sessionId, name });
}

// module: peers — rejects with String
export async function answerPeerTask(sessionId: string, task: number, accept: boolean): Promise<void> {
  return invoke<void>("answer_peer_task", { sessionId, task, accept });
}

// module: peers — rejects with String
export async function startPeerTask(sessionId: string, task: number): Promise<boolean> {
  return invoke<boolean>("start_peer_task", { sessionId, task });
}

// module: peers — rejects with String
export async function sendPeerTask(sessionId: string, to: string, text: string): Promise<void> {
  return invoke<void>("send_peer_task", { sessionId, to, text });
}

// module: peers — rejects with String
export async function setPeerNote(sessionId: string, note: string): Promise<void> {
  return invoke<void>("set_peer_note", { sessionId, note });
}

// module: peers — rejects with String
export async function cancelPeerTask(sessionId: string, task: number): Promise<string> {
  return invoke<string>("cancel_peer_task", { sessionId, task });
}
