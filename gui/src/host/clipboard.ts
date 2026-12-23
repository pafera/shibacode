// `@tauri-apps/plugin-clipboard-manager`'s `writeText`. The
// async clipboard API needs a secure context (http://127.0.0.1 qualifies) and a
// user gesture; a failure falls back to the host, which owns the real clipboard.
import { invoke } from "./core";

export async function writeText(text: string): Promise<void> {
  const clipboard = navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === "function") {
    try {
      await clipboard.writeText(text);
      return;
    } catch {
      // Falls through: no permission or no gesture.
    }
  }
  await invoke("plugin:clipboard-manager|write_text", { text });
}

export async function readText(): Promise<string> {
  const clipboard = navigator.clipboard;
  if (clipboard && typeof clipboard.readText === "function") {
    try {
      return await clipboard.readText();
    } catch {
      // Falls through.
    }
  }
  return invoke<string>("plugin:clipboard-manager|read_text", {});
}
