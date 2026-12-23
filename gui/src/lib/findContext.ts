import { createContext, useContext } from "react";

/** The find bar's query; "" when closed. */
export const FindContext = createContext("");

/** True when a collapsible block must expand so its matches are rendered. */
export function useFindHit(text: string): boolean {
  const q = useContext(FindContext);
  return q !== "" && text.toLowerCase().includes(q.toLowerCase());
}
