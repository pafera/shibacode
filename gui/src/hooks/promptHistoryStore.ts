import { listUserPrompts } from "../bridge/commands";
import type { UserPromptEntry } from "../types";

// One `list_user_prompts` fetch per cwd, shared by every consumer.
//
// Two hooks want this list — the Composer's ArrowUp cycle and the history
// search modal — and each used to invoke the command itself. The backend
// parses every session file in the project to build it (~1s on a large
// history), so opening a project paid for that walk twice, concurrently.
//
// Cached per cwd rather than refetched: the only thing that adds to the list
// mid-session is the user submitting a prompt, which `appendPrompt` folds in
// locally. `invalidate` exists for a caller that knows the corpus changed
// underneath it.

type Listener = (entries: UserPromptEntry[]) => void;

const cache = new Map<string, UserPromptEntry[]>();
const inFlight = new Map<string, Promise<UserPromptEntry[]>>();
const listeners = new Map<string, Set<Listener>>();

function emit(cwd: string, entries: UserPromptEntry[]) {
  listeners.get(cwd)?.forEach((l) => l(entries));
}

// The project's prompts, fetching once and sharing the promise with any
// concurrent caller.
export function getPrompts(cwd: string): Promise<UserPromptEntry[]> {
  const cached = cache.get(cwd);
  if (cached) return Promise.resolve(cached);
  const pending = inFlight.get(cwd);
  if (pending) return pending;

  const p = listUserPrompts(cwd)
    // The generated wrapper types this as UserPromptEntry[], but a null
    // resolution would still throw
    // on the consumer's .map. Coerce here, once, for every consumer.
    .then((entries) => {
      const list = Array.isArray(entries) ? entries : [];
      cache.set(cwd, list);
      emit(cwd, list);
      return list;
    })
    .finally(() => {
      inFlight.delete(cwd);
    });
  inFlight.set(cwd, p);
  return p;
}

// Prepend a just-submitted prompt, so both consumers see it without a
// refetch. No-op before the first fetch for this cwd resolves — the fetch
// itself will carry the prompt through the delta table.
export function appendPrompt(cwd: string, entry: UserPromptEntry) {
  const cached = cache.get(cwd);
  if (!cached) return;
  const next = [entry, ...cached];
  cache.set(cwd, next);
  emit(cwd, next);
}

// Subscribe to changes for `cwd`. Returns the unsubscribe function.
export function subscribe(cwd: string, listener: Listener): () => void {
  let set = listeners.get(cwd);
  if (!set) {
    set = new Set();
    listeners.set(cwd, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) listeners.delete(cwd);
  };
}

// Drop the cached list so the next `getPrompts` refetches.
export function invalidate(cwd?: string) {
  if (cwd === undefined) {
    cache.clear();
    inFlight.clear();
    return;
  }
  cache.delete(cwd);
  inFlight.delete(cwd);
}

/** `text` as the history may keep it: a `/connect` without its pairing code (`peer::commands::without_code`). */
export function withoutCode(text: string): string {
  // A space inside quotes does not end a word, unless a quote is left open.
  const closed = text.split('"').length % 2 === 1;
  const [cmd, ...words] = text.trim().match(closed ? /(?:"[^"]*"|[^\s"])+/g : /\S+/g) ?? [];
  if (cmd !== "/connect") return text;
  const alone = words.filter((w) => !w.startsWith("--")).length === 1;
  const isCode = (w: string) => /^[0-9a-z]{16}$/i.test(w.replace(/["-]/g, ""));
  return [cmd, ...words.filter((w) => w.startsWith("--") || w.includes(":") || (alone && !isCode(w)))
    // A code typed inside the quotes goes too.
    .map((w) => w.split(" ").filter((p) => !isCode(p)).join(" "))].join(" ");
}
