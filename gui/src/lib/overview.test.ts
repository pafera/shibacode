import { describe, it, expect } from "vitest";
import {
  overviewGridColumns,
  projectNameForCwd,
  describeTab,
  tabKindGlyph,
  conversationSnapshotLines,
} from "./overview";
import type { Project, Tab, ViewMessage } from "../types";

const project = (cwd: string, name: string): Project => ({
  cwd,
  name,
  session_count: 0,
  last_updated_unix: 0,
});

const tab = (overrides: Partial<Tab> & Pick<Tab, "id" | "kind" | "title" | "cwd">): Tab => ({
  ...overrides,
});

const msg = (overrides: Partial<ViewMessage> & Pick<ViewMessage, "role" | "text">): ViewMessage => ({
  reasoning: null,
  tool_calls: [],
  tool_call_id: null,
  images: [],
  ...overrides,
});

describe("overviewGridColumns", () => {
  it("keeps the grid close to square via ceil(sqrt(n))", () => {
    expect(overviewGridColumns(1)).toBe(1);
    expect(overviewGridColumns(2)).toBe(2);
    expect(overviewGridColumns(3)).toBe(2);
    expect(overviewGridColumns(4)).toBe(2);
    expect(overviewGridColumns(5)).toBe(3);
    expect(overviewGridColumns(9)).toBe(3);
    expect(overviewGridColumns(10)).toBe(4);
  });

  it("never returns less than 1 so repeat(cols, 1fr) is always safe", () => {
    expect(overviewGridColumns(0)).toBe(1);
  });
});

describe("projectNameForCwd", () => {
  const projects = [project("/Users/alice/projects/shibacode-old", "shibacode")];

  it("prefers the registered project name", () => {
    expect(projectNameForCwd("/Users/alice/projects/shibacode-old", projects)).toBe("shibacode");
  });

  it("falls back to the final path segment for an unknown cwd", () => {
    expect(projectNameForCwd("/tmp/scratch", projects)).toBe("scratch");
  });

  it("falls back to the raw cwd when there is no segment", () => {
    expect(projectNameForCwd("", projects)).toBe("");
  });

  it("reads a Windows cwd's last segment, either separator", () => {
    expect(projectNameForCwd("C:/Users/ada/my project", projects)).toBe("my project");
    expect(projectNameForCwd("C:\\Users\\ada\\proj\\", projects)).toBe("proj");
  });
});

describe("describeTab", () => {
  const projects = [project("/p/shibacode", "shibacode")];

  it("uses the fullPreview as the conversation subtitle", () => {
    const d = describeTab(
      tab({ id: "conv-1", kind: "conversation", title: "Fix bug", cwd: "/p/shibacode", fullPreview: "Fix the login bug please" }),
      projects,
    );
    expect(d).toMatchObject({ kind: "conversation", projectName: "shibacode", title: "Fix bug", subtitle: "Fix the login bug please" });
  });

  it("uses the cwd basename as the terminal subtitle", () => {
    const d = describeTab(tab({ id: "term-1", kind: "terminal", title: "shibacode", cwd: "/p/shibacode" }), projects);
    expect(d.subtitle).toBe("shibacode");
  });

  it("uses a Windows cwd's folder name as the terminal subtitle", () => {
    const d = describeTab(
      tab({ id: "term-2", kind: "terminal", title: "t", cwd: "C:/Users/ada/work" }),
      projects,
    );
    expect(d.subtitle).toBe("work");
  });

  it("has no subtitle for settings", () => {
    const d = describeTab(tab({ id: "settings", kind: "settings", title: "Settings", cwd: "" }), projects);
    expect(d.subtitle).toBeNull();
  });
});

describe("tabKindGlyph", () => {
  it("maps each kind to a distinct glyph", () => {
    const glyphs = new Set(["conversation", "terminal", "settings"].map((k) => tabKindGlyph(k as Tab["kind"])));
    expect(glyphs.size).toBe(3);
  });
});

describe("conversationSnapshotLines", () => {
  it("prefixes user messages and renders assistant text + tool calls", () => {
    const lines = conversationSnapshotLines(
      [
        msg({ role: "user", text: "hello" }),
        msg({ role: "assistant", text: "hi there", tool_calls: [{ id: "1", name: "read_file", arguments: "{}" }] }),
      ],
      "",
    );
    expect(lines).toContain("› hello");
    expect(lines).toContain("hi there");
    expect(lines).toContain("⚙ read_file");
  });

  it("appends in-progress streamed text so a running turn shows movement", () => {
    const lines = conversationSnapshotLines([msg({ role: "user", text: "go" })], "partial answer");
    expect(lines).toContain("partial answer");
  });

  it("returns only the last maxLines lines (shows the tail)", () => {
    const many = Array.from({ length: 100 }, (_, i) => msg({ role: "user", text: `line ${i}` }));
    const lines = conversationSnapshotLines(many, "", 10);
    expect(lines.length).toBe(10);
    expect(lines[lines.length - 1]).toBe("› line 99");
  });

  it("skips system messages (chrome, not content)", () => {
    const lines = conversationSnapshotLines([msg({ role: "system", text: "you are a helpful agent" })], "");
    expect(lines).toEqual([]);
  });
});
