import { describe, expect, it } from "vitest";
import { classifyDroppedPaths, imageMimeFor, insertPathReferences, isImagePath } from "./dragDropFiles";

describe("imageMimeFor / isImagePath", () => {
  it("recognizes png/jpg/jpeg/gif/webp, case-insensitively", () => {
    expect(imageMimeFor("/a/b.PNG")).toBe("image/png");
    expect(imageMimeFor("/a/b.jpg")).toBe("image/jpeg");
    expect(imageMimeFor("/a/b.jpeg")).toBe("image/jpeg");
    expect(imageMimeFor("/a/b.gif")).toBe("image/gif");
    expect(imageMimeFor("/a/b.webp")).toBe("image/webp");
  });

  it("returns null for non-image extensions and extension-less paths", () => {
    expect(imageMimeFor("/a/b.pdf")).toBeNull();
    expect(imageMimeFor("/a/README")).toBeNull();
    expect(isImagePath("/a/b.txt")).toBe(false);
    expect(isImagePath("/a/b.png")).toBe(true);
  });
});

describe("classifyDroppedPaths", () => {
  it("splits images from other files, preserving order within each group", () => {
    const { images, files } = classifyDroppedPaths([
      "/a/one.png",
      "/a/notes.txt",
      "/a/two.jpeg",
      "/a/src.rs",
    ]);
    expect(images).toEqual(["/a/one.png", "/a/two.jpeg"]);
    expect(files).toEqual(["/a/notes.txt", "/a/src.rs"]);
  });

  it("handles an all-image or all-file drop", () => {
    expect(classifyDroppedPaths(["/a.png", "/b.gif"])).toEqual({ images: ["/a.png", "/b.gif"], files: [] });
    expect(classifyDroppedPaths(["/a.rs", "/b.md"])).toEqual({ images: [], files: ["/a.rs", "/b.md"] });
  });

  it("handles an empty drop", () => {
    expect(classifyDroppedPaths([])).toEqual({ images: [], files: [] });
  });
});

describe("insertPathReferences", () => {
  it("is a no-op on an empty path list", () => {
    expect(insertPathReferences("hello", [])).toBe("hello");
  });

  it("inlines a single path with surrounding spaces", () => {
    expect(insertPathReferences("", ["/a/b.rs"])).toBe(" /a/b.rs ");
    expect(insertPathReferences("fix this:", ["/a/b.rs"])).toBe("fix this: /a/b.rs ");
  });

  it("joins multiple paths one per line, after a blank line when text precedes them", () => {
    expect(insertPathReferences("", ["/a.rs", "/b.rs"])).toBe("/a.rs\n/b.rs\n");
    expect(insertPathReferences("see these:", ["/a.rs", "/b.rs"])).toBe("see these:\n\n/a.rs\n/b.rs\n");
  });

  it("trims trailing whitespace off existing text before appending", () => {
    expect(insertPathReferences("hello   ", ["/a.rs"])).toBe("hello /a.rs ");
  });
});
