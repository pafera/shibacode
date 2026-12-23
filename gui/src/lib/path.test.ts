import { describe, it, expect } from "vitest";
import {
  baseName,
  isAbsolutePath,
  joinPath,
  parentDir,
  pathRelative,
  pathRoot,
  pathSegments,
  quotePath,
} from "./path";

describe("quotePath", () => {
  it("wraps a plain path in double quotes", () => {
    expect(quotePath("src/foo.ts")).toBe('"src/foo.ts"');
  });

  it("quotes a path containing spaces", () => {
    expect(quotePath("/a/b c/d.rs")).toBe('"/a/b c/d.rs"');
  });

  it("escapes embedded double quotes", () => {
    expect(quotePath('/a/he"llo')).toBe('"/a/he\\"llo"');
  });
});

describe("pathRelative", () => {
  it("returns the relative path when `to` is under `from`", () => {
    expect(pathRelative("/project", "/project/src/foo.ts")).toBe("src/foo.ts");
  });

  it("returns '.' when both paths are equal", () => {
    expect(pathRelative("/project", "/project")).toBe(".");
  });

  it("returns the absolute `to` unchanged when it is not under `from`", () => {
    expect(pathRelative("/project", "/other/bar.ts")).toBe("/other/bar.ts");
  });

  it("handles a trailing slash on `from`", () => {
    expect(pathRelative("/project/", "/project/src/foo.ts")).toBe("src/foo.ts");
  });

  it("normalises Windows backslashes", () => {
    expect(pathRelative("C:\\project", "C:\\project\\src\\foo.ts")).toBe(
      "src/foo.ts",
    );
  });

  it("compares drive-rooted paths case-insensitively", () => {
    expect(pathRelative("c:/x", "C:/x/y")).toBe("y");
    expect(pathRelative("C:/X", "c:/x/y/z")).toBe("y/z");
    expect(pathRelative("c:/x", "C:/other")).toBe("C:/other");
  });

  it("compares UNC paths case-insensitively", () => {
    expect(pathRelative("//srv/share/Proj", "//srv/share/proj/src")).toBe("src");
  });
});

describe("pathRoot", () => {
  it("gives the drive root for a drive path, keeping its separator style", () => {
    expect(pathRoot("C:/a")).toBe("C:/");
    expect(pathRoot("C:\\a")).toBe("C:\\");
    expect(pathRoot("C:/")).toBe("C:/");
  });

  it("gives the UNC share root", () => {
    expect(pathRoot("\\\\server\\share\\x")).toBe("\\\\server\\share");
    expect(pathRoot("//server/share/x")).toBe("//server/share");
  });

  it("gives / for a POSIX path", () => {
    expect(pathRoot("/a")).toBe("/");
    expect(pathRoot("/")).toBe("/");
  });

  it("gives '' for a relative path, and for a drive-relative one", () => {
    expect(pathRoot("a/b")).toBe("");
    expect(pathRoot("C:x")).toBe("");
  });
});

describe("isAbsolutePath", () => {
  it("is true for /x, C:/x, C:\\x and a UNC path", () => {
    expect(isAbsolutePath("/x")).toBe(true);
    expect(isAbsolutePath("C:/x")).toBe(true);
    expect(isAbsolutePath("C:\\x")).toBe(true);
    expect(isAbsolutePath("\\\\server\\share\\x")).toBe(true);
  });

  it("is false for a relative or drive-relative path", () => {
    expect(isAbsolutePath("a/b")).toBe(false);
    expect(isAbsolutePath("C:x")).toBe(false);
  });
});

describe("baseName", () => {
  it("gives the last segment, ignoring trailing separators", () => {
    expect(baseName("C:/a/b/")).toBe("b");
    expect(baseName("/home/u/x")).toBe("x");
    expect(baseName("C:\\a\\b")).toBe("b");
  });

  it("gives the root's own label for a root-only path", () => {
    expect(baseName("C:/")).toBe("C:");
    expect(baseName("/")).toBe("/");
  });

  it("handles a path with spaces and a UNC path", () => {
    expect(baseName("C:/Users/Jane Doe/proj")).toBe("proj");
    expect(baseName("//server/share/dir/file.txt")).toBe("file.txt");
  });
});

describe("parentDir", () => {
  it("walks up one segment", () => {
    expect(parentDir("C:/a/b")).toBe("C:/a");
    expect(parentDir("C:/a")).toBe("C:/");
    expect(parentDir("/a/b")).toBe("/a");
    expect(parentDir("/a")).toBe("/");
  });

  it("is null at a root", () => {
    expect(parentDir("C:/")).toBeNull();
    expect(parentDir("/")).toBeNull();
  });

  it("keeps the backslash style of its input", () => {
    expect(parentDir("C:\\a\\b")).toBe("C:\\a");
    expect(parentDir("C:\\a")).toBe("C:\\");
  });
});

describe("joinPath", () => {
  it("joins without doubling a trailing separator", () => {
    expect(joinPath("C:/", "a")).toBe("C:/a");
    expect(joinPath("/", "a")).toBe("/a");
    expect(joinPath("C:/x", "a/b")).toBe("C:/x/a/b");
  });

  it("follows the base's separator style", () => {
    expect(joinPath("C:\\x", "a/b")).toBe("C:\\x\\a\\b");
  });

  it("returns the base for an empty relative part", () => {
    expect(joinPath("C:/x", "")).toBe("C:/x");
  });
});

describe("pathSegments", () => {
  it("gives the segments after the root", () => {
    expect(pathSegments("C:/a/b")).toEqual(["a", "b"]);
    expect(pathSegments("/a/b")).toEqual(["a", "b"]);
    expect(pathSegments("C:\\a\\b")).toEqual(["a", "b"]);
  });

  it("gives [] for a root", () => {
    expect(pathSegments("C:/")).toEqual([]);
    expect(pathSegments("/")).toEqual([]);
  });
});
