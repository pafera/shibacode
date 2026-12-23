import { useEffect, useRef } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
  onAction,
} from "@tauri-apps/plugin-notification";
import type { PluginListener } from "@tauri-apps/api/core";
import { bringWindowToFront } from "../bridge/commands";
import { useUiStore } from "../stores/ui";
import { baseName } from "../lib/path";
import type { ShowDesktopNotificationPayload } from "../types";

// Show a native OS notification on `show_desktop_notification` backend events
// (app unfocused, AI finished); clicking one brings the window to front and
// activates the originating session's tab.
export function useDesktopNotifications() {
  const permissionReady = useRef(false); // avoid re-requesting on every event

  useEffect(() => {
    let cancelled = false;
    let unlistenAction: PluginListener | null = null;
    let unlistenEvent: UnlistenFn | null = null;

    const setup = async () => {
      if (!permissionReady.current) {
        if (await isPermissionGranted()) {
          permissionReady.current = true;
        } else {
          const perm = await requestPermission();
          if (perm === "granted") {
            permissionReady.current = true;
          }
        }
      }

      unlistenAction = await onAction((notification) => {
        if (notification.extra?.session_id) {
          const sid = notification.extra.session_id as string;
          useUiStore.getState().setActiveTabForSession(sid);
          bringWindowToFront().catch((err) =>
            console.error("bring_window_to_front failed:", err),
          );
        }
      });

      if (cancelled) {
        unlistenAction.unregister();
        return;
      }

      unlistenEvent = await listen<ShowDesktopNotificationPayload>(
        "show_desktop_notification",
        (event) => {
          const { session_id, cwd, kind, tool } = event.payload;
          if (!permissionReady.current) return;
          const projectDir = baseName(cwd);
          // Approval = blocked run, not idle; name the tool for urgency.
          const body =
            kind === "approval"
              ? `${projectDir} — Waiting for your approval${tool ? `: ${tool}` : ""}`
              : `${projectDir} — Ready for input`;
          sendNotification({
            title: "ShibaCode",
            body,
            extra: { session_id },
          });
        },
      );

      if (cancelled) {
        unlistenAction.unregister();
        unlistenEvent();
      }
    };

    setup().catch((err) => console.error("useDesktopNotifications setup failed:", err));

    return () => {
      cancelled = true;
      unlistenAction?.unregister();
      unlistenEvent?.();
    };
  }, []);
}
