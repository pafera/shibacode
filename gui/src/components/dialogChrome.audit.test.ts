import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// App's zoom wrapper is `transform: scale(factor)` sized `100/factor vw x
// 100/factor vh`. A transformed ancestor becomes the containing block for a
// fixed descendant, so a `vh`/`vw` anywhere under it measures the *unscaled*
// viewport and is then scaled again: at 120% zoom a `90vh` panel is 108vh of
// screen and its buttons land below the window, unclickable. Dialogs cap in
// `%` of their fixed overlay (`dialogPanel`), and every other element sizes
// through `lib/viewportUnits.ts` (`zoomVh`/`zoomVw`). Both are enforced here.

const SRC = join(__dirname, "..");

/** Every `.ts`/`.tsx` under gui/src, excluding tests. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.tsx?$/.test(name) && !name.includes(".test.")) out.push(p);
  }
  return out;
}

/** Drop comments so a doc comment explaining the bug cannot trip the audit. */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const rel = (file: string) => relative(SRC, file).split("\\").join("/");

// The wrapper's own sizing in App.tsx (plus the notice that sits outside the
// wrapper, whose 90vw is unscaled) and the helper's own strings are the only
// legitimate viewport units in the tree.
const ALLOWED_UNITS: Record<string, string[]> = {
  "App.tsx": ["100vh", "100vw", "90vw"],
  "lib/viewportUnits.ts": ["100vh", "100vw"],
};

describe("viewport units under the UI zoom wrapper", () => {
  it("only the wrapper itself and the helper use raw vh/vw", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const name = rel(file);
      const allowed = ALLOWED_UNITS[name] ?? [];
      const code = stripComments(readFileSync(file, "utf8"));
      for (const unit of code.match(/\b\d+(?:\.\d+)?v[hw]\b/g) ?? []) {
        if (!allowed.includes(unit)) offenders.push(`${name}: ${unit}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("the helper divides by --ui-scale so zoom is not applied twice", () => {
    const src = stripComments(readFileSync(join(SRC, "lib/viewportUnits.ts"), "utf8"));
    expect(src).toMatch(/export function zoomVh/);
    expect(src).toMatch(/export function zoomVw/);
    expect(src).toMatch(/var\(--ui-scale, 1\)/);
  });
});

describe("dialog chrome", () => {
  it("every dialog panel uses dialogPanel and has a dialogBody scroll region", () => {
    const missingPanel: string[] = [];
    const missingBody: string[] = [];
    let dialogs = 0;
    for (const file of sourceFiles(SRC)) {
      const src = readFileSync(file, "utf8");
      if (!/role="dialog"/.test(src)) continue;
      // Overview is a full-screen overlay, not a capped panel.
      if (rel(file) === "components/Overview.tsx") continue;
      dialogs++;
      if (!/dialogPanel\(/.test(src)) missingPanel.push(rel(file));
      if (!/dialogBody\(/.test(src)) missingBody.push(rel(file));
    }
    // Sanity: the walk really saw the dialogs.
    expect(dialogs).toBeGreaterThan(15);
    expect(missingPanel).toEqual([]);
    expect(missingBody).toEqual([]);
  });

  it("dialogPanel is a flex column that clips and dialogBody scrolls", () => {
    const src = stripComments(readFileSync(join(SRC, "components/dialogChrome.ts"), "utf8"));
    expect(src).toMatch(/flexDirection:\s*"column"/);
    expect(src).toMatch(/overflow:\s*"hidden"/);
    expect(src).toMatch(/export function dialogPanel/);
    expect(src).toMatch(/export function dialogBody/);
    expect(src).toMatch(/overflowY:\s*"auto"/);
    expect(src).toMatch(/minHeight:\s*0/);
  });
});
