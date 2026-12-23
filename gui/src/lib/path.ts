/** Double-quotes a path so a prompt can't misread the spaces in it. */
export function quotePath(path: string): string {
  return `"${path.replace(/"/g, '\\"')}"`;
}

// Separators are split on /[\\/]+/ everywhere here, and the separator style of
// the output follows the input's first separator, so a Windows path written
// `C:\x` stays backslashed while `C:/x` (the host's convention) stays slashed.

/** First separator in `p`, or "" when it has none. */
function separatorOf(p: string): "" | "/" | "\\" {
  for (const ch of p) {
    if (ch === "\\" || ch === "/") return ch as "\\" | "/";
  }
  return "";
}

const UNC_ROOT = /^[\\/]{2}[^\\/]+[\\/][^\\/]+/;
// A drive-rooted path needs its separator: "C:x" is drive-relative, not absolute.
const DRIVE_ROOT = /^[A-Za-z]:[\\/]/;

/** Root of an absolute path: "C:/" for "C:/a" (and "C:\\" for "C:\\a"), "\\\\server\\share" for UNC, "/" for "/a"; "" when relative. */
export function pathRoot(p: string): string {
  const unc = p.match(UNC_ROOT);
  if (unc) {
    const sep = separatorOf(p) || "/";
    return sep + sep + unc[0].split(/[\\/]+/).filter(Boolean).join(sep);
  }
  const drive = p.match(DRIVE_ROOT);
  if (drive) return drive[0];
  if (p.startsWith("/") || p.startsWith("\\")) return p[0];
  return "";
}

/** True for "/x", "C:/x", "C:\\x", "\\\\server\\share\\x". "C:x" (drive-relative) is false. */
export function isAbsolutePath(p: string): boolean {
  return pathRoot(p) !== "";
}

/** Segments after the root: "C:/a/b" → ["a","b"]; "/a/b" → ["a","b"]. */
export function pathSegments(p: string): string[] {
  const all = p.split(/[\\/]+/).filter(Boolean);
  const root = pathRoot(p);
  if (!root) return all;
  const rootSegs = root.split(/[\\/]+/).filter(Boolean);
  return all.slice(rootSegs.length);
}

/** Last segment, ignoring trailing separators: "C:/a/b/" → "b"; "C:/" → "C:"; "/" → "/". */
export function baseName(p: string): string {
  const segs = pathSegments(p);
  if (segs.length > 0) return segs[segs.length - 1];
  const root = pathRoot(p);
  if (!root) return p;
  // Root only: "C:/" reads as "C:", and a bare "/" stays "/".
  return root.replace(/[\\/]+$/, "") || root;
}

/** Parent directory, or null at a root: "C:/a/b" → "C:/a"; "C:/a" → "C:/"; "C:/" → null; "/a" → "/"; "/" → null. */
export function parentDir(p: string): string | null {
  const segs = pathSegments(p);
  if (segs.length === 0) return null;
  const root = pathRoot(p);
  const sep = separatorOf(p) || "/";
  const parentSegs = segs.slice(0, -1);
  if (!root) return parentSegs.length > 0 ? parentSegs.join(sep) : null;
  if (parentSegs.length === 0) return root;
  const prefix = root.endsWith(sep) ? root : root + sep;
  return prefix + parentSegs.join(sep);
}

/** Join a relative path onto a base with the base's separator style. */
export function joinPath(base: string, rel: string): string {
  const relSegs = rel.split(/[\\/]+/).filter(Boolean);
  if (relSegs.length === 0) return base;
  const sep = separatorOf(base) || separatorOf(rel) || "/";
  const joined = relSegs.join(sep);
  if (/[\\/]$/.test(base)) return base + joined;
  if (base === "") return joined;
  return base + sep + joined;
}

export function pathRelative(from: string, to: string): string {
  const a = from.replace(/\\/g, "/").replace(/\/+$/, "");
  const b = to.replace(/\\/g, "/").replace(/\/+$/, "");
  // Windows hands the same folder out as both `c:/x` and `C:/x/y`, and UNC
  // paths are case-insensitive there too.
  const fold = (/^[A-Za-z]:/.test(a) && /^[A-Za-z]:/.test(b)) ||
    (/^\/\//.test(a) && /^\/\//.test(b));
  const same = fold ? a.toLowerCase() === b.toLowerCase() : a === b;
  if (same) return ".";
  const under = fold ? b.toLowerCase().startsWith(a.toLowerCase() + "/") : b.startsWith(a + "/");
  if (!under) return to;
  // Slice by the folded length: toLowerCase can change a string's length for
  // some non-ASCII characters, and the offsets are into `b`, not `b.toLowerCase()`.
  return b.slice(a.toLowerCase().length + 1);
}
