import { tailLines, tailRawLines } from "./subagentPanel";

const old = (t: string, n: number) => t.split("\n").filter((l) => l.trim().length > 0).slice(-n);
const inputs = ["", "\n", "a", "a\n", "\n\na\n\nb\n  \nc\n\n", "a\nb\nc\nd\ne\nf\ng\nh", "\nx", "  \n  \n"];

test("tailLines equals the split-based result", () => {
  for (const t of inputs) for (const n of [1, 2, 6, 20]) expect(tailLines(t, n)).toEqual(old(t, n));
});

test("tailRawLines equals split().slice(-n)", () => {
  for (const t of inputs) for (const n of [1, 2, 6, 20]) expect(tailRawLines(t, n)).toEqual(t.split("\n").slice(-n));
});
