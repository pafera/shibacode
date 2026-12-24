// Typed command wrappers. Argument names are camelCased; a wrapper whose
// marker says "rejects with <E>" rejects with `E` on failure — TS cannot
// type a rejection, so callers still need their own error handling.
//
// This file is a barrel: the wrappers live in ./generated/*.ts, chunked by
// host module so no one file both is long and carries a
// wide export surface (the pair gate in scripts/check-file-size.sh). Import
// from here, as before.
export * from "./generated/appearance";
export * from "./generated/approval_preview";
export * from "./generated/background_jobs";
export * from "./generated/branch_panel";
export * from "./generated/browser_panel";
export * from "./generated/budget_panel";
export * from "./generated/commands_2";
export * from "./generated/commands";
export * from "./generated/drag_drop";
export * from "./generated/extensions_panel";
export * from "./generated/file_browser";
export * from "./generated/fonts";
export * from "./generated/goal_panel";
export * from "./generated/hang_watch";
export * from "./generated/instructions_panel";
export * from "./generated/lsp_panel";
export * from "./generated/mcp_panel";
export * from "./generated/mod";
export * from "./generated/model_options_panel";
export * from "./generated/parallel_panel";
export * from "./generated/peer_dialog";
export * from "./generated/provider_panel_scopes";
export * from "./generated/provider_panel";
export * from "./generated/secrets_panel";
export * from "./generated/shiba_panel";
export * from "./generated/sidebar";
export * from "./generated/sound_panel";
export * from "./generated/speech_panel";
export * from "./generated/status_bar";
export * from "./generated/time_limit_panel";
export * from "./generated/tools_panel";
export * from "./generated/turns";
export * from "./generated/voice";
