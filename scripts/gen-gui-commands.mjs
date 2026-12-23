// Build `data/gui/commands.json`, the GUI command table.
//
// The router dispatches a request by looking its `cmd` up here and calling
// that module's `dispatch`. The table is generated from the bridge
// wrappers under `gui/src/bridge/generated/` and never edited by hand:
//
//   // module: <module>[ — rejects with <E>]
//   export async function <camel>(<params>): Promise<<T>> {
//     return invoke<<T>>("<cmd>", { <keys> });
//   }
//
//   node scripts/gen-gui-commands.mjs           write the table
//   node scripts/gen-gui-commands.mjs --check   exit 1 when it differs from a fresh run
//
// No dependencies, no network: node alone, so the gate can run it before `npm ci`.
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const GENERATED = path.join(ROOT, "gui", "src", "bridge", "generated");
const OUT = path.join(ROOT, "data", "gui", "commands.json");

/// Split on top-level `sep`, respecting `(`, `<`, `[`, `{` nesting.
function splitTopLevel(text, sep) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "(" || c === "<" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === ">" || c === "]" || c === "}") depth--;
    else if (c === sep && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out.map((s) => s.trim()).filter((s) => s.length > 0);
}

/// The type argument of `Promise<…>` (or `invoke<…>`) starting at `open`.
function typeArgument(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "<") depth++;
    else if (text[i] === ">") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i).trim();
    }
  }
  throw new Error(`unbalanced type argument in: ${text}`);
}

/// One wrapper's rows: its module marker, signature and invoke call.
function parseWrappers(file, text) {
  const lines = text.split("\n");
  const rows = [];
  let module = null;
  let rejects = "none";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const comment = /^\/\/ module: ([a-z_]+)(?: — rejects with (String|CommandError))?$/.exec(line);
    if (comment) {
      module = comment[1];
      rejects = comment[2] ?? "none";
      continue;
    }
    if (!line.startsWith("export async function ")) continue;
    if (!module) throw new Error(`${file}:${i + 1}: a wrapper with no \`// module: …\` comment above it`);

    const sig = /^export async function ([A-Za-z0-9_]+)\((.*)\): Promise<(.+)> \{$/.exec(line);
    if (!sig) throw new Error(`${file}:${i + 1}: unrecognised wrapper signature: ${line}`);
    const params = new Map();
    for (const p of splitTopLevel(sig[2], ",")) {
      const at = p.indexOf(":");
      if (at < 0) throw new Error(`${file}:${i + 1}: parameter without a type: ${p}`);
      params.set(p.slice(0, at).trim(), p.slice(at + 1).trim());
    }

    const body = lines.slice(i + 1, i + 4).join(" ").trim();
    const call = /^return invoke<(.*?)>\("([a-z0-9_]+)"(?:, \{(.*)\})?\);/.exec(body);
    if (!call) throw new Error(`${file}:${i + 1}: unrecognised invoke call: ${body}`);
    const cmd = call[2];
    const returns = typeArgument(`Promise<${sig[3]}>`, "Promise<".length - 1);
    const invokeReturns = call[1].trim();
    if (invokeReturns !== returns) {
      throw new Error(`${file}:${i + 1}: ${cmd}: invoke<${invokeReturns}> disagrees with Promise<${returns}>`);
    }

    const args = [];
    for (const entry of splitTopLevel(call[3] ?? "", ",")) {
      const at = entry.indexOf(":");
      const key = (at < 0 ? entry : entry.slice(0, at)).trim();
      const local = at < 0 ? entry.trim() : entry.slice(at + 1).trim();
      const ts = params.get(local);
      if (ts === undefined) {
        throw new Error(`${file}:${i + 1}: ${cmd}: \`${local}\` is not a parameter of ${sig[1]}`);
      }
      args.push({ key, ts });
    }

    rows.push({ cmd, module, args, returns_ts: returns, rejects });
  }
  return rows;
}

/// Every row, sorted by `cmd` — the one canonical rendering of the table.
export function generateTable() {
  const rows = [];
  for (const file of fs.readdirSync(GENERATED).sort()) {
    if (!file.endsWith(".ts")) continue;
    rows.push(...parseWrappers(file, fs.readFileSync(path.join(GENERATED, file), "utf8")));
  }
  rows.sort((a, b) => (a.cmd < b.cmd ? -1 : a.cmd > b.cmd ? 1 : 0));
  return rows;
}

/// The file's bytes: two-space JSON, one trailing newline.
export function render(rows) {
  return JSON.stringify(rows, null, 2) + "\n";
}

function main(argv) {
  const check = argv.includes("--check");
  const text = render(generateTable());
  const rows = JSON.parse(text);
  if (check) {
    let current = null;
    try {
      current = fs.readFileSync(OUT, "utf8");
    } catch {
      current = null;
    }
    if (current !== text) {
      console.error(`gen-gui-commands: ${path.relative(ROOT, OUT)} is stale; run \`node scripts/gen-gui-commands.mjs\``);
      process.exit(1);
    }
    console.log(`gen-gui-commands: ${rows.length} rows, up to date`);
    return;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log(`gen-gui-commands: wrote ${rows.length} rows to ${path.relative(ROOT, OUT)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
