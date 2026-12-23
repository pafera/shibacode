import { useEffect, useRef, useState } from "react";

export function useAutoScroll() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [userScrolledUp, setUserScrolledUp] = useState(false);
  // Mirror readable from the ResizeObserver callback (closes over stale state otherwise).
  const userScrolledUpRef = useRef(false);
  // Last scrollTop, to detect direction: only a genuine decrease (upward move)
  // should reveal the Latest button; our own pins only move toward the bottom.
  const prevScrollTopRef = useRef(0);
  // Window (ms) during which a real user scroll gesture is considered active.
  // scrollTop can decrease from mid-stream reflow with no user gesture; a
  // wheel/touch/drag is the only signal an upward move was intentional.
  const gestureUntilRef = useRef(0);

  // Pin to bottom via scrollTop (not scrollIntoView, which in WebKit can nudge
  // ancestor scrollers too), landing exactly at bottom so handleScroll never
  // misreads it as a user scroll-up.
  function scrollToBottom() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    prevScrollTopRef.current = el.scrollTop;
  }

  function setStuck(scrolledUp: boolean) {
    if (userScrolledUpRef.current === scrolledUp) return;
    userScrolledUpRef.current = scrolledUp;
    setUserScrolledUp(scrolledUp);
  }

  // Marks a gesture active for 150ms, covering the frame or two of latency
  // before its trailing scroll event(s) arrive.
  function markGesture() {
    gestureUntilRef.current = Date.now() + 150;
  }

  // Direction-based, not gap-based: a gap test misfires during fast streaming
  // (scrollToBottom's own scroll event lands after scrollHeight has grown
  // further). Re-stick only near the bottom; reveal only on an upward move
  // coinciding with a real user gesture.
  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 64;
    const movedUp = el.scrollTop < prevScrollTopRef.current - 1;
    prevScrollTopRef.current = el.scrollTop;
    if (atBottom) setStuck(false);
    else if (movedUp && Date.now() < gestureUntilRef.current) setStuck(true);
  }

  // ResizeObserver instead of a state-dependency list: content growth (any
  // source) and viewport shrink (e.g. TasksPanel expanding) both need a re-pin.
  useEffect(() => {
    const viewport = scrollRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const ro = new ResizeObserver(() => {
      if (!userScrolledUpRef.current) scrollToBottom();
    });
    ro.observe(content);
    ro.observe(viewport);
    return () => ro.disconnect();
  }, []);

  // Re-pin when the user opts back into following (content height may not
  // change, so the ResizeObserver alone wouldn't fire); also keeps the ref in sync.
  useEffect(() => {
    userScrolledUpRef.current = userScrolledUp;
    if (!userScrolledUp) scrollToBottom();
  }, [userScrolledUp]);

  return {
    scrollRef,
    contentRef,
    userScrolledUp,
    setUserScrolledUp,
    handleScroll,
    markGesture,
    unpin: () => setStuck(true),
  };
}
