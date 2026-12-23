// `data/gui/commands.json` is the GUI command table — the router dispatches
// from it, so a command the front end calls but the table lacks is a dead
// panel at runtime. Checks the table against the bridge wrappers both ways.
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

const GUI_ROOT = path.resolve(__dirname, "../..");
const GENERATED = path.join(GUI_ROOT, "src", "bridge", "generated");
const TABLE = path.resolve(GUI_ROOT, "..", "data", "gui", "commands.json");

interface Row {
  cmd: string;
  module: string;
  args: { key: string; ts: string }[];
  returns_ts: string;
  rejects: "none" | "String" | "CommandError";
}

function readTable(): Row[] {
  return JSON.parse(fs.readFileSync(TABLE, "utf8")) as Row[];
}

/// Every `invoke<…>("<cmd>"` literal under `gui/src/bridge/generated/`.
function wrapperCommands(): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of fs.readdirSync(GENERATED).sort()) {
    if (!file.endsWith(".ts")) continue;
    const text = fs.readFileSync(path.join(GENERATED, file), "utf8");
    for (const m of text.matchAll(/invoke<[^(]*>\(\s*"([a-z0-9_]+)"/g)) {
      out.set(m[1], file);
    }
  }
  return out;
}

describe("data/gui/commands.json drift", () => {
  it("has a row for every invoke() the front end makes", () => {
    const rows = new Set(readTable().map((r) => r.cmd));
    const missing = [...wrapperCommands().keys()].filter((cmd) => !rows.has(cmd));
    expect(missing).toEqual([]);
  });

  it("has a wrapper for every row", () => {
    const wrappers = wrapperCommands();
    const orphans = readTable()
      .map((r) => r.cmd)
      .filter((cmd) => !wrappers.has(cmd));
    expect(orphans).toEqual([]);
  });

  it("names a module on every row", () => {
    const bad = readTable()
      .filter((r) => !r.module)
      .map((r) => r.cmd);
    expect(bad).toEqual([]);
  });
});
