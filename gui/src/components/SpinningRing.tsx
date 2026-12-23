const KEYFRAMES = `
@keyframes sweep {
  0%   { left: -6px; opacity: 0; }
  15%  { opacity: 1; }
  45%  { opacity: 1; }
  55%  { left: 42px; opacity: 0; }
  100% { left: 42px; opacity: 0; }
}

@keyframes glow {
  0%   { filter: brightness(1); }
  50%  { filter: brightness(1.6); }
  100% { filter: brightness(1); }
}
`;

const SEGMENTS = 5;
const SEGMENT_W = 6;
const TRACK_W = 40;
const DEFAULT_H = 14;

export function SpinningRing({ deg: _deg, height = DEFAULT_H, color = "var(--ui-accent-primary)", className, style }: { deg: number; height?: number; color?: string; className?: string; style?: React.CSSProperties }) {
  const SEGMENT_H = height;
  return (
    <span
      role="img"
      aria-label="Thinking…"
      className={className}
      style={{ display: "inline-flex", alignItems: "center", verticalAlign: "middle", ...style }}
    >
      <style dangerouslySetInnerHTML={{ __html: KEYFRAMES }} />
      <span
        style={{
          display: "inline-block",
          width: TRACK_W,
          height: height,
          borderRadius: 2,
          position: "relative",
          overflow: "hidden",
          flexShrink: 0,
        }}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span
            key={i}
            style={{
              display: "inline-block",
              width: SEGMENT_W,
              height: SEGMENT_H,
              borderRadius: 1,
              background: color,
              position: "absolute",
              top: 0,
              animation: `sweep 1.2s ease-in-out ${i * 0.12}s infinite, glow 1.2s ease-in-out ${i * 0.12}s infinite`,
            }}
          />
        ))}
      </span>
    </span>
  );
}
