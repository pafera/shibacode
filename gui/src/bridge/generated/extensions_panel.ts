// Typed command wrappers (extensions_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { MemoryProposalDto, NoteDto, PackDto, SkillDto } from "../../types";

// module: extensions — rejects with String
export async function clearMemoryProposals(cwd: string): Promise<void> {
  return invoke<void>("clear_memory_proposals", { cwd });
}

// module: extensions
export async function dismissMemoryProposal(cwd: string, index: number): Promise<boolean> {
  return invoke<boolean>("dismiss_memory_proposal", { cwd, index });
}

// module: extensions
export async function listMemoryProposals(cwd: string): Promise<MemoryProposalDto[]> {
  return invoke<MemoryProposalDto[]>("list_memory_proposals", { cwd });
}

// module: extensions
export async function listNotes(cwd: string): Promise<NoteDto[]> {
  return invoke<NoteDto[]>("list_notes", { cwd });
}

// module: extensions
export async function listPacks(): Promise<PackDto[]> {
  return invoke<PackDto[]>("list_packs");
}

// module: extensions
export async function listSkills(): Promise<SkillDto[]> {
  return invoke<SkillDto[]>("list_skills");
}

// module: extensions — rejects with String
export async function removePack(name: string): Promise<string> {
  return invoke<string>("remove_pack", { name });
}

// module: extensions — rejects with String
export async function updatePack(name: string): Promise<string> {
  return invoke<string>("update_pack", { name });
}

