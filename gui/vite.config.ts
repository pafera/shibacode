/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The host's IPC is a loopback HTTP+WebSocket server inside the shibacode
// process, so every `@tauri-apps/*` import is aliased to a shim under
// `src/host/`. Under vitest (`mode === "test"`) nothing is aliased: the suite
// runs against the real `@tauri-apps` packages and its `vi.mock`s.
const hostAliases = [
  { find: "@tauri-apps/api/core", replacement: "/src/host/core.ts" },
  { find: "@tauri-apps/api/event", replacement: "/src/host/event.ts" },
  { find: "@tauri-apps/api/webview", replacement: "/src/host/webview.ts" },
  { find: "@tauri-apps/plugin-dialog", replacement: "/src/host/dialog.ts" },
  { find: "@tauri-apps/plugin-notification", replacement: "/src/host/notification.ts" },
  { find: "@tauri-apps/plugin-clipboard-manager", replacement: "/src/host/clipboard.ts" },
];

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  clearScreen: false,
  // The host's CSP has media-src 'self': an inlined data: sound never plays.
  build: { assetsInlineLimit: (file: string) => (file.endsWith(".mp3") ? false : undefined) },
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  ...(mode === "test" ? {} : { resolve: { alias: hostAliases } }),
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    cache: false,
    exclude: ["**/node_modules/**", "**/dist/**"],
  },
}));
