import { useEffect, useRef } from "react";

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// Trap Tab focus within the container while `active`. Returns a ref for the
// modal's outer overlay. On activation, saves the focused element and focuses
// the `data-autofocus` child (fallback: first focusable), so Enter confirms
// the marked primary action instead of DOM's first button. On deactivation,
// restores focus. Can't use React's `autoFocus`: it fires on mount, before
// the timer below would move focus away from it.
export function useFocusTrap(active: boolean, opts?: { guardTyping?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (active) {
      previousFocusRef.current = document.activeElement as HTMLElement;
      const prev = previousFocusRef.current;
      // Arrived mid-typing: park focus on the dialog so a stray Enter/Space can't confirm.
      const typing = !!opts?.guardTyping && !!prev &&
        (prev.tagName === "TEXTAREA" || prev.tagName === "INPUT" || prev.isContentEditable);
      const timer = setTimeout(() => {
        const container = containerRef.current;
        if (!container) return;
        const initial = typing ? container :
          container.querySelector<HTMLElement>("[data-autofocus]") ??
          container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        initial?.focus();
      }, 50);
      return () => {
        clearTimeout(timer);
        previousFocusRef.current?.focus();
        previousFocusRef.current = null;
      };
    }
  }, [active]);

  useEffect(() => {
    if (!active) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;

      const container = containerRef.current;
      if (!container) return;

      const focusables = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active]);

  return containerRef;
}
