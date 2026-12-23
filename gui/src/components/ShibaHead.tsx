import { useEffect, useRef, useState } from "react";
import { Tooltip } from "./Tooltip";

import orangeIn from "../assets/shiba/orange/in.png";
import orangeExt1 from "../assets/shiba/orange/ext1.png";
import orangeOut from "../assets/shiba/orange/out.png";
import orangeExt2 from "../assets/shiba/orange/ext2.png";
import blackIn from "../assets/shiba/black/in.png";
import blackExt1 from "../assets/shiba/black/ext1.png";
import blackOut from "../assets/shiba/black/out.png";
import blackExt2 from "../assets/shiba/black/ext2.png";
import whiteIn from "../assets/shiba/white/in.png";
import whiteExt1 from "../assets/shiba/white/ext1.png";
import whiteOut from "../assets/shiba/white/out.png";
import whiteExt2 from "../assets/shiba/white/ext2.png";
import sesameIn from "../assets/shiba/sesame/in.png";
import sesameExt1 from "../assets/shiba/sesame/ext1.png";
import sesameOut from "../assets/shiba/sesame/out.png";
import sesameExt2 from "../assets/shiba/sesame/ext2.png";

// Tongue animated across 4 frames (in/ext1/out/ext2, same bbox across all coats so
// coat switch never shifts the head). Sway substitutes for a blink — the photo's eyes are closed.

/** A selectable shiba coat. The frame ramp is identical across coats. */
export type ShibaCoat = "orange" | "black" | "white" | "sesame";

// Sprites per coat, tongue-length order [in, ext1, out, ext2].
const SPRITES: Record<ShibaCoat, string[]> = {
  orange: [orangeIn, orangeExt1, orangeOut, orangeExt2],
  black: [blackIn, blackExt1, blackOut, blackExt2],
  white: [whiteIn, whiteExt1, whiteOut, whiteExt2],
  sesame: [sesameIn, sesameExt1, sesameOut, sesameExt2],
};

const IDLE_PHASE_TICKS = 6; // ~600ms per loll step
const THINK_PHASE_TICKS = 3; // ~300ms per pant step
const THINK_SWAY_TICKS = 5; // ~500ms per sway phase

// Idle: full ping-pong loll. Thinking: pant between the two longest-tongue frames.
const IDLE_LOOP = [0, 1, 2, 3, 2, 1];
const THINK_LOOP = [2, 3];
const THINK_SWAY = [0, 1, 2, 1]; // left → centre → right → centre
const SWAY_DEG = 5;

/** The sprite index (0–3) to show at a given tick. Pure — exported for tests. */
export function frameIndexFor(tick: number, thinking: boolean): number {
  if (thinking) {
    return THINK_LOOP[Math.floor(tick / THINK_PHASE_TICKS) % THINK_LOOP.length];
  }
  return IDLE_LOOP[Math.floor(tick / IDLE_PHASE_TICKS) % IDLE_LOOP.length];
}

/** The head-tilt in degrees at a given tick: 0 while idle, a sway while thinking. */
export function swayDegFor(tick: number, thinking: boolean): number {
  if (!thinking) return 0;
  const phase = THINK_SWAY[Math.floor(tick / THINK_SWAY_TICKS) % THINK_SWAY.length];
  return (phase - 1) * SWAY_DEG; // -SWAY_DEG, 0, +SWAY_DEG
}

// Owns its own tick so only this subtree re-renders: 100ms while thinking, one loll step
// per IDLE_PHASE_TICKS otherwise. Renders only when the pose changes; paused while hidden.
export function ShibaHead({
  thinking = false,
  design = "orange",
  fill = "height",
}: {
  thinking?: boolean;
  design?: ShibaCoat;
  /** "height": stretch to the row height and derive width. "width": fill the
   *  strip width and derive height (the prompt panel's side edge). */
  fill?: "height" | "width";
}) {
  const tickRef = useRef(0);
  // Encoded pose (frame, sway); an unchanged value skips the re-render.
  const [pose, setPose] = useState(() => frameIndexFor(0, thinking) * 100 + swayDegFor(0, thinking));
  // Seed ≈ prior fixed footprint (56 × 107/128) so first paint is close before the resize observer measures.
  const [size, setSize] = useState(fill === "width" ? 128 : 47);
  const ref = useRef<HTMLDivElement>(null);
  const frames = SPRITES[design];

  useEffect(() => {
    const step = thinking ? 1 : IDLE_PHASE_TICKS;
    const tick = () => {
      tickRef.current += step;
      const t = tickRef.current;
      setPose(frameIndexFor(t, thinking) * 100 + swayDegFor(t, thinking));
    };
    let id: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (id === undefined && !document.hidden) id = setInterval(tick, step * 100);
    };
    const stop = () => {
      if (id !== undefined) clearInterval(id);
      id = undefined;
    };
    const onVis = () => (document.hidden ? stop() : start());
    start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [thinking]);

  // WebKit workaround: it won't reliably transfer a flex-stretched height through
  // `aspect-ratio` into a width — the item collapses to zero. So measure the
  // resolved axis and set an explicit pixel size on the other one instead.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      if (fill === "width") {
        const w = el.clientWidth;
        if (w > 0) setSize((w * 128) / 107);
      } else {
        const h = el.clientHeight;
        if (h > 0) setSize((h * 107) / 128);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fill]);

  // Mode flip: render from the current tick immediately, not the stale pose.
  const frame = frameIndexFor(tickRef.current, thinking);
  const sway = swayDegFor(tickRef.current, thinking);
  void pose;

  return (
    <Tooltip
      content="ShibaCode"
      style={
        fill === "width"
          ? { display: "flex", width: "100%", flexShrink: 0, alignSelf: "stretch" }
          : { flexShrink: 0, alignSelf: "stretch" }
      }
    >
      <div
        ref={ref}
        data-testid="shiba-head"
        aria-hidden
        style={{
          flexShrink: 0,
          userSelect: "none",
          // Stretch to composer row height; width is measured from that height
          // (or the reverse when filling a side strip's width).
          alignSelf: "stretch",
          width: fill === "width" ? "100%" : size,
          height: fill === "width" ? size : undefined,
          position: "relative",
          // Pivot from the chin so the head rocks, not slides; transition smooths ticks into a rock.
          transformOrigin: "bottom center",
          transform: `rotate(${sway}deg)`,
          transition: "transform 0.2s ease-in-out",
        }}
      >
        {/* All frames stay mounted, toggled via opacity, to avoid mid-animation decode flicker. */}
        {frames.map((src, i) => (
          <img
            key={i}
            src={src}
            alt=""
            draggable={false}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "contain",
              opacity: i === frame ? 1 : 0,
            }}
          />
        ))}
      </div>
    </Tooltip>
  );
}
