import { useEffect, useRef, useState } from "react";
import { useHover } from "../hooks/useHover";

export function useSoundPopover() {
  const [showSoundPopup, setShowSoundPopup] = useState(false);
  const [popupPos, setPopupPos] = useState<{ top: number; right: number } | null>(null);
  const soundPopupRef = useRef<HTMLDivElement>(null);
  const soundBtnRef = useRef<HTMLButtonElement>(null);
  const soundPopupPortalRef = useRef<HTMLDivElement>(null);
  const [soundHov, soundHovH] = useHover();

  // Position the popup above the button when it opens.
  useEffect(() => {
    if (!showSoundPopup) {
      setPopupPos(null);
      return;
    }
    const btn = soundBtnRef.current;
    if (btn) {
      const r = btn.getBoundingClientRect();
      setPopupPos({ top: r.top + r.height + 6, right: window.innerWidth - r.right });
    }
  }, [showSoundPopup]);

  // Close the sound popover when clicking outside the button or the portal popup.
  useEffect(() => {
    if (!showSoundPopup) return;
    function handleClick(e: MouseEvent) {
      const target = e.target as Node;
      const onBtn = soundBtnRef.current?.contains(target);
      const onPopup = soundPopupPortalRef.current?.contains(target);
      if (!onBtn && !onPopup) {
        setShowSoundPopup(false);
      }
    }
    // Delay adding the listener so the same click that opened the popover doesn't close it.
    const id = setTimeout(() => document.addEventListener("mousedown", handleClick), 0);
    return () => {
      clearTimeout(id);
      document.removeEventListener("mousedown", handleClick);
    };
  }, [showSoundPopup]);

  // Close on Escape.
  useEffect(() => {
    if (!showSoundPopup) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setShowSoundPopup(false);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [showSoundPopup]);

  return {
    showSoundPopup,
    setShowSoundPopup,
    popupPos,
    soundPopupRef,
    soundBtnRef,
    soundPopupPortalRef,
    soundHov,
    soundHovH,
  };
}
