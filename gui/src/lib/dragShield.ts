// Transparent full-window shield used while a dock drag or resize is in
// flight: the native browser webview swallows mousemove without it, and a
// drag must also not select text across panels.

export function armDragShield(cursor: string): () => void {
  const el = document.createElement("div");
  el.setAttribute("data-dock-shield", "");
  el.style.position = "fixed";
  el.style.left = "0";
  el.style.top = "0";
  el.style.right = "0";
  el.style.bottom = "0";
  el.style.zIndex = "9999";
  el.style.cursor = cursor;
  document.body.appendChild(el);
  const prevCursor = document.documentElement.style.cursor;
  const prevSelect = document.documentElement.style.userSelect;
  document.documentElement.style.cursor = cursor;
  document.documentElement.style.userSelect = "none";
  return () => {
    el.remove();
    document.documentElement.style.cursor = prevCursor;
    document.documentElement.style.userSelect = prevSelect;
  };
}
