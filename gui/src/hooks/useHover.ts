import { useCallback, useState } from "react";

// Hover state plus stable onMouseEnter/onMouseLeave handlers.
export function useHover(): [
  boolean,
  { onMouseEnter: () => void; onMouseLeave: () => void },
] {
  const [hovered, setHovered] = useState(false);
  const handlers = {
    onMouseEnter: useCallback(() => setHovered(true), []),
    onMouseLeave: useCallback(() => setHovered(false), []),
  };
  return [hovered, handlers];
}
