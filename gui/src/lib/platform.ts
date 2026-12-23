/** The OS the page runs on. The host is always on the same machine (loopback). */
export function hostOS(): "mac" | "windows" | "linux" {
  // `||`, not `??`: userAgentData.platform is specified to be "" when the
  // hint is unavailable, and an empty string is not nullish, so `??` would
  // never fall back to navigator.platform (and hostOS would read "linux" on
  // Windows).
  const p = (
    (navigator as any).userAgentData?.platform ||
    navigator.platform ||
    ""
  ).toLowerCase();
  if (p.includes("mac")) return "mac";
  if (p.includes("win")) return "windows";
  return "linux";
}

/**
 * The clause a sandbox notice puts after "this host has no …": Windows has no
 * OS sandbox backend at all (the host side is `src/exec/sandbox/detect.shiba`),
 * everywhere else it names the two backends the host can find.
 */
export function sandboxBackendText(): string {
  if (hostOS() === "windows") {
    return "this host has no OS sandbox backend (Windows has none yet)";
  }
  return "this host has no sandbox-exec (macOS) or bwrap (Linux)";
}

/** Pick between the Windows and the everywhere-else wording. */
export function osText(windows: string, other: string): string {
  return hostOS() === "windows" ? windows : other;
}
