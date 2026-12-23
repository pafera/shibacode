# Layout rules of the desktop interface

## Dockable panels sit on absolute boxes so a panel never re-parents

The four GUI panels — the prompt area, the subagents panel, the tasks panel and
the browser pane — dock to any of a frame's four edges. The frame lays their
boxes out with `computeDockLayout` (`gui/src/lib/dock.ts`) and renders them in
one flat list under the frame, absolutely positioned. The obvious layout — a
flex row per edge and a flex column per strip — would move a panel's DOM node
to a different parent when its edge changed, and that remounts it: the native
browser webview is a child view the host positions over the well's rectangle
and cannot be re-parented, and a terminal would lose its PTY and scrollback.

Two consequences follow. A panel's node stays keyed by its id for the whole
life of the frame: moving it changes only its box style, and hiding it (no
subagents running, the active tab has no browser) is `display: none` rather
than an unmount, which is also what makes the webview read as covered
(`isCovered`). And sizes are layout px: the frame sits inside App's zoom
wrapper, so any measured screen-px box is divided by the UI scale before it
becomes a stored size, as the sidebar and browser drags already do.

A panel's *contents* also reorient with the edge, because a side strip is tall
and narrow and a top/bottom row is wide and short. `isSideEdge(edge)` in
`gui/src/lib/dock.ts` is the single test: the prompt's shiba fills the strip
width (deriving its height from the sprite aspect), its input takes its own
row, and the button cluster becomes one auto-fit grid (`minmax(min(82px,
100%), 1fr)`) so it reflows to any panel width and height; the browser's
address field takes its own row with the pills wrapping below it, the subagent
cards become one per row, and the short-row height caps on subagents/tasks drop
so the strip's own box scrolls. Each panel reads its edge from the dock store
(`useDockStore`), so the reorientation is a render, not a remount, and the
browser webview's well is untouched by it.

## Popup menus portal above every panel and never clip

The docked panels all clip their contents (`overflow: hidden` on a non-fixed
row, `auto` on a side strip), and the output area does too, so an absolute
dropdown anchored inside the composer was cut off at the neighbouring region:
the mode and sandbox menus, the dock-edge picker, and the pane context menu
all disappeared under the output area. `MenuPopover`
(`gui/src/components/MenuPopover.tsx`) renders those menus through
`createPortal` into the app's zoom root (`[data-ui-root]`, or `document.body`
outside the app) with `POPUP_Z_INDEX` above dialogs, drop zones and tooltips,
and positions them in layout px relative to that root with edge clamping and
up/down flipping. `ContextMenu` portals the same way, so cursor-anchored menus
cannot be clipped either. The mode and sandbox menus also carry
`data-mode-menu`/`data-sandbox-menu` on the portal, because their
outside-click closers match the portal node rather than an in-tree ancestor.

## Dialogs cap in `%`, never `vh`/`vw`, and only their body scrolls

Every dialog is `position: fixed; inset: 0`, rendered inside `App.tsx`'s zoom
wrapper — a `transform: scale(factor)` element sized `100/factor vw × 100/factor
vh`. A transformed ancestor becomes the containing block for a fixed descendant,
so `vh`/`vw` inside a dialog measure the *unscaled* viewport and are then scaled
again. At 120% zoom a `90vh` panel became 108vh of screen and its Approve/Deny
row landed below the window, unclickable; at 200% it was 180vh. Percentages
resolve against the overlay, which already tracks the visible viewport at every
zoom.

So a dialog panel is capped in `%` (`dialogPanel(maxHeight, maxWidth)` in
`gui/src/components/dialogChrome.ts`), is a flex column that clips, and its
body region (`dialogBody()`) is the scroll region between a pinned header and
pinned actions. A dialog may still scroll an inner pane (a rail, a capped
footer); the body is the region that takes the space the header and actions
leave. Anything under the wrapper that needs a fraction of the *visible*
viewport — not a dialog — uses `zoomVh()`/`zoomVw()` from
`gui/src/lib/viewportUnits.ts`, which divide by the `--ui-scale` variable App
sets from `uiScalePercent`. `dialogChrome.audit.test.ts` scans all of `gui/src`
for a raw `vh`/`vw` and requires every `role="dialog"` panel to call both
helpers, so a new one cannot reintroduce it.

