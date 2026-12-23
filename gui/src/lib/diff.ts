// Line-level diff producing rows aligned for a BEFORE/AFTER table. `equal`
// rows are context (dimmed); `replace` pairs a removed/added line; `remove`/
// `add` are unpaired (other side null). Plain LCS, dependency-free.
export type DiffRow = {
  kind: "equal" | "remove" | "add" | "replace";
  left: string | null;
  right: string | null;
};

type Op = { t: "equal" | "remove" | "add"; line: string };

// Split into lines, dropping one trailing newline ("a\nb\n" -> 2 lines).
// Empty body -> zero lines, so an empty old/new_string is insert/delete, not
// a blank-line change.
function splitLines(s: string): string[] {
  const body = s.endsWith("\n") ? s.slice(0, -1) : s;
  return body === "" ? [] : body.split("\n");
}

// LCS-backtracked edit script over two line arrays.
function lcsOps(a: string[], b: string[]): Op[] {
  const m = a.length;
  const n = b.length;
  // dp[i][j] = LCS length of a[i..] and b[j..].
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      ops.push({ t: "equal", line: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      ops.push({ t: "remove", line: a[i] });
      i++;
    } else {
      ops.push({ t: "add", line: b[j] });
      j++;
    }
  }
  while (i < m) ops.push({ t: "remove", line: a[i++] });
  while (j < n) ops.push({ t: "add", line: b[j++] });
  return ops;
}

export function diffLines(oldText: string, newText: string): DiffRow[] {
  const ops = lcsOps(splitLines(oldText), splitLines(newText));
  const rows: DiffRow[] = [];
  let k = 0;
  while (k < ops.length) {
    if (ops[k].t === "equal") {
      rows.push({ kind: "equal", left: ops[k].line, right: ops[k].line });
      k++;
      continue;
    }
    // A contiguous run of removals followed by a run of additions is the
    // shape of a replacement: zip them position-by-position so the changed
    // lines land on the same row, then spill the leftovers as one-sided rows.
    const removes: string[] = [];
    while (k < ops.length && ops[k].t === "remove") removes.push(ops[k++].line);
    const adds: string[] = [];
    while (k < ops.length && ops[k].t === "add") adds.push(ops[k++].line);
    const paired = Math.min(removes.length, adds.length);
    for (let p = 0; p < paired; p++) {
      rows.push({ kind: "replace", left: removes[p], right: adds[p] });
    }
    for (let p = paired; p < removes.length; p++) {
      rows.push({ kind: "remove", left: removes[p], right: null });
    }
    for (let p = paired; p < adds.length; p++) {
      rows.push({ kind: "add", left: null, right: adds[p] });
    }
  }
  return rows;
}
