import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { applyAppearanceTheme } from "./theme/uiTheme";
import { DEFAULT_APPEARANCE } from "./theme/types";
import { installMonoFontVar } from "./lib/fonts";

// Paint the default theme's CSS variables before first render so components
// styled with var(--ui-*) never flash unstyled; App then loads the persisted
// appearance and re-applies it.
applyAppearanceTheme(DEFAULT_APPEARANCE);
// Same reason: every monospace box in the chrome reads var(--ui-mono), and a
// bare generic family can resolve to a zero-metric face on Linux (lib/fonts.ts).
installMonoFontVar();

// Margin reset is load-bearing: root is height:100vh, so the browser-default
// body{margin:8px} would clip the bottom status bar. Placeholder opacity is
// forced to 1 and color inherited so it matches input text contrast (incl.
// --ui-hover-text-contrast) instead of the near-invisible browser default.
const style = document.createElement("style");
style.textContent = `
  html, body { margin: 0; padding: 0; }
  input::placeholder, textarea::placeholder {
    color: inherit !important;
    opacity: 1 !important;
  }

  /* Conversation content containment: a flex item's min-width defaults to
   * min-content, so wide markdown (code blocks, tables, long tokens) forces
   * flex ancestors wide, pushing the composer off-edge. These rules keep each
   * wide block scrolling/wrapping within its own bubble instead. overflow-wrap:
   * anywhere (not break-word) is what actually shrinks the min-content width;
   * <pre> ignores wrapping and scrolls horizontally instead. */
  .conv-content { overflow-wrap: anywhere; }
  .conv-content pre { max-width: 100%; overflow-x: auto; }
  .conv-content table { display: block; max-width: 100%; overflow-x: auto; }
  /* A GFM table arrives as a bare UA table: no borders, no cell padding, and a
   * header row that reads like the body. */
  .conv-content th, .conv-content td {
    border: 1px solid var(--chrome-border);
    padding: 3px 8px;
  }
  .conv-content th { background: var(--chrome-bg-deep); text-align: left; }
  .conv-content img { max-width: 100%; height: auto; }

  ::highlight(find-match) { background: var(--ui-control-surface); color: var(--ui-text-primary); }
  ::highlight(find-current) { background: var(--ui-accent-primary); color: var(--chrome-bg-deep); }
  [data-find-current] { outline: 2px solid var(--ui-accent-primary); }

  /* The UA stylesheet gives these the bare generic \`monospace\`, which
   * WebKitGTK can resolve to a zero-metric face (lib/fonts.ts). Every line of
   * markdown with inline code then got a broken line box: drag-select hit the
   * line below the cursor and the highlight skipped whole lines. 0.85em keeps
   * the size the generic's 13px-of-16px quirk used to give. */
  code, pre, kbd, samp, tt { font-family: var(--ui-mono); }
  pre, :not(pre) > code, kbd, samp, tt { font-size: 0.85em; }
`;
document.head.appendChild(style);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
