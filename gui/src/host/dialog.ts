// `@tauri-apps/plugin-dialog`'s `open` is a host request: only
// the native side can show a real file picker. Two call sites, both `open`.
import { invoke } from "./core";

export interface DialogFilter {
  name: string;
  extensions: string[];
}

export interface OpenDialogOptions {
  directory?: boolean;
  multiple?: boolean;
  defaultPath?: string;
  title?: string;
  filters?: DialogFilter[];
}

export type OpenDialogReturn<T extends OpenDialogOptions> = T["multiple"] extends true
  ? string[] | null
  : string | null;

export async function open<T extends OpenDialogOptions>(
  options: T = {} as T,
): Promise<OpenDialogReturn<T>> {
  return invoke<OpenDialogReturn<T>>("plugin:dialog|open", { options });
}

export async function save(options: Record<string, unknown> = {}): Promise<string | null> {
  return invoke<string | null>("plugin:dialog|save", { options });
}

export async function message(text: string, options: Record<string, unknown> = {}): Promise<void> {
  await invoke("plugin:dialog|message", { message: text, options });
}

export async function ask(text: string, options: Record<string, unknown> = {}): Promise<boolean> {
  return invoke<boolean>("plugin:dialog|ask", { message: text, options });
}

export async function confirm(text: string, options: Record<string, unknown> = {}): Promise<boolean> {
  return invoke<boolean>("plugin:dialog|confirm", { message: text, options });
}
