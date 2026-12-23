// `@tauri-apps/plugin-notification` over the Web Notification
// API when the page has it (a browser always does; the native helper's webview
// does too), else a host request. `onAction` maps a click back to the host so
// the click can focus the originating session's tab.
import { invoke, type PluginListener } from "./core";

export type Permission = "granted" | "denied" | "default";

export interface Options {
  title: string;
  body?: string;
  extra?: Record<string, unknown>;
}

export interface Action {
  extra?: Record<string, unknown>;
}

type ActionHandler = (action: Action) => void;

const actionHandlers = new Set<ActionHandler>();

function hasWebNotifications(): boolean {
  return typeof window !== "undefined" && typeof window.Notification !== "undefined";
}

export async function isPermissionGranted(): Promise<boolean> {
  if (hasWebNotifications()) return window.Notification.permission === "granted";
  return invoke<boolean>("plugin:notification|is_permission_granted", {});
}

export async function requestPermission(): Promise<Permission> {
  if (hasWebNotifications()) return (await window.Notification.requestPermission()) as Permission;
  return invoke<Permission>("plugin:notification|request_permission", {});
}

export async function sendNotification(options: Options | string): Promise<void> {
  const { title, body, extra } = typeof options === "string" ? { title: options, body: undefined, extra: undefined } : options;
  if (!hasWebNotifications()) {
    await invoke("plugin:notification|notify", { options: { title, body, extra } });
    return;
  }
  const notification = new window.Notification(title, { body });
  notification.onclick = () => {
    window.focus();
    for (const handler of [...actionHandlers]) handler({ extra });
  };
}

/** Subscribe to a notification click; resolves with a revocable listener. */
export async function onAction(handler: ActionHandler): Promise<PluginListener> {
  actionHandlers.add(handler);
  return {
    async unregister() {
      actionHandlers.delete(handler);
    },
  };
}

export async function onNotificationReceived(handler: ActionHandler): Promise<PluginListener> {
  return onAction(handler);
}

/** Test seam: drop every registered action handler. */
export function resetActionHandlers(): void {
  actionHandlers.clear();
}
