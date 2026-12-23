// Viewport units inside App's zoom wrapper.
//
// The wrapper is `transform: scale(factor)` sized `100/factor vw x 100/factor
// vh`, so a raw `vh`/`vw` anywhere inside it measures the *unscaled* viewport
// and is then scaled again: a `50vh` tooltip is 60vh of screen at 120% zoom.
// To size a fraction of the visible viewport, divide by `--ui-scale` (set by
// App.tsx from uiScalePercent; 1 when unset). Dialogs do not need this: they
// cap in `%` of their fixed overlay (`dialogPanel` in components/dialogChrome).

export function zoomVh(fraction: number): string {
  return `calc(100vh / var(--ui-scale, 1) * ${fraction})`;
}

export function zoomVw(fraction: number): string {
  return `calc(100vw / var(--ui-scale, 1) * ${fraction})`;
}
