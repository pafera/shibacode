import { useEffect } from "react";

// Close an overlay on Escape. Bubble-phase (not capture): an inner input with
// its own Escape handling (e.g. PermissionRulesModal's filter) can
// stopPropagation to claim it first. `active` gates listener registration so a
// hidden overlay never swallows the key.
export function useEscapeClose(active: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [active, onClose]);
}
