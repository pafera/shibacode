// Pure classification/insertion helpers for the composer's drag-and-drop
// handler. Kept side-effect-free so the path logic is unit-testable
// without a Tauri runtime.

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** Extension-based image sniff — matches `read_dropped_image`'s allowlist on the host side. */
export function imageMimeFor(path: string): string | null {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return IMAGE_MIME[ext] ?? null;
}

export function isImagePath(path: string): boolean {
  return imageMimeFor(path) !== null;
}

/** Splits dropped paths into images (png/jpg/jpeg/gif/webp) and everything else. */
export function classifyDroppedPaths(paths: string[]): { images: string[]; files: string[] } {
  const images: string[] = [];
  const files: string[] = [];
  for (const p of paths) (isImagePath(p) ? images : files).push(p);
  return { images, files };
}

/**
 * Appends path references to `prev`, mirroring the composer's existing
 * "+ Add files" insertion: a single path gets inline spacing, multiple join
 * one-per-line after a blank line.
 */
export function insertPathReferences(prev: string, paths: string[]): string {
  if (paths.length === 0) return prev;
  const insertion = paths.length === 1 ? ` ${paths[0]} ` : paths.join("\n");
  const trimmed = prev.trimEnd();
  if (paths.length === 1) return trimmed ? trimmed + insertion : insertion;
  return trimmed ? trimmed + "\n\n" + insertion + "\n" : insertion + "\n";
}
