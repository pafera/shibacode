// Typed command wrappers (browser_panel). `scripts/gen-gui-commands.mjs` reads the
// marker comment above each wrapper into data/gui/commands.json;
// src/host/commands.drift.test.ts checks the two agree.
// The typed wrappers are re-exported from ./commands.ts — import from there.
import { invoke } from "@tauri-apps/api/core";

import type { BrowserPermissions, PageInfo, PermissionsView, ViewportInfo } from "../../types";

// module: browser — rejects with CommandError
export async function browserClosePane(paneId: string): Promise<void> {
  return invoke<void>("browser_close_pane", { paneId });
}

// module: browser — rejects with CommandError
export async function browserOpenUrl(paneId: string, url: string): Promise<PageInfo> {
  return invoke<PageInfo>("browser_open_url", { paneId, url });
}

// module: browser — rejects with CommandError
export async function browserPageInfo(paneId: string): Promise<PageInfo | null> {
  return invoke<PageInfo | null>("browser_page_info", { paneId });
}

// module: browser — rejects with CommandError
export async function browserPermissions(paneId: string): Promise<PermissionsView | null> {
  return invoke<PermissionsView | null>("browser_permissions", { paneId });
}

// module: browser — rejects with CommandError
export async function browserReloadPage(paneId: string): Promise<PageInfo> {
  return invoke<PageInfo>("browser_reload_page", { paneId });
}

// module: browser — rejects with CommandError
export async function browserResizeViewport(paneId: string, width: number | null, height: number | null): Promise<ViewportInfo> {
  return invoke<ViewportInfo>("browser_resize_viewport", { paneId, width, height });
}

// module: browser — rejects with CommandError
export async function browserSetBounds(paneId: string, sessionId: string | null, x: number, y: number, width: number, height: number, visible: boolean): Promise<void> {
  return invoke<void>("browser_set_bounds", { paneId, sessionId, x, y, width, height, visible });
}

// module: browser — rejects with CommandError
export async function browserSetPermissions(paneId: string, permissions: BrowserPermissions): Promise<BrowserPermissions> {
  return invoke<BrowserPermissions>("browser_set_permissions", { paneId, permissions });
}

