/**
 * The monospace face list the whole GUI renders in.
 *
 * Named faces come first and the bare generic `monospace` is only the last
 * resort, on purpose. WebKitGTK on Linux resolves the generic through
 * fontconfig and can report zero ascent/descent for it: on a Manjaro box that
 * maps `monospace` to Adwaita Mono, the generic spelling measures 0/0 while
 * `'Adwaita Mono'` measures 13/4.
 *
 * A zero-metric font gives an inline box a 0px content area, so anything with a
 * background paints as its padding alone (the sidebar's `/ search sessions…`
 * pill was a 4px blue band with its text spilling out), and it makes xterm size
 * every row to 0px (a blank terminal pane). Naming the face keeps the same look
 * with real metrics.
 *
 * DOM code should not inline this string: `installMonoFontVar()` publishes it as
 * `--ui-mono` and inline styles ask for `fontFamily: "var(--ui-mono)"`. This
 * literal is for the installer and for consumers that cannot read CSS —
 * xterm.js measures fonts on a canvas, so it needs the face list itself.
 */
export const MONO_FONT_FAMILY =
  "'SF Mono', Menlo, Monaco, 'Cascadia Mono', Consolas, 'JetBrains Mono', " +
  "'Adwaita Mono', 'DejaVu Sans Mono', 'Ubuntu Mono', 'Liberation Mono', 'Courier New', monospace";

/** The custom property DOM code uses in `fontFamily`. */
export const MONO_FONT_VAR = "--ui-mono";

/**
 * Publish MONO_FONT_FAMILY as `--ui-mono`. Called from `main.tsx` before the
 * first render, next to the theme variables, so nothing paints in the wrong
 * face even for a frame. Idempotent; the `root` argument exists for tests.
 */
export function installMonoFontVar(root: HTMLElement = document.documentElement): void {
  root.style.setProperty(MONO_FONT_VAR, MONO_FONT_FAMILY);
}
