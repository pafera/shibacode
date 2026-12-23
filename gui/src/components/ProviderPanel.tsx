import { useCallback, useEffect, useState } from "react";
import {
  applyCompactProvider,
  applyFallbackProvider,
  applyProvider,
  applySecondaryFallbackProvider,
  applySubagentProvider,
  applyVisionProxyProvider,
  deepseekPeakStatus,
  getCompactSettings,
  getFallbackSettings,
  getProviderSettings,
  getSecondaryFallbackSettings,
  getSubagentSettings,
  getVisionProxySettings,
  listAllowedProviders,
  listModelEndpoints,
  listModels,
  listProviders,
  listRecentModelPairs,
  providerIsGateway,
  providerRegion,
  providerNeedsKey,
  setAllowedProviders,
  setApiKey,
} from "../bridge/commands";
import { fmtInvokeError } from "../lib/invokeError";
import type { CommandOutcome, DeepSeekPeakStatus, ModelDto, ModelEndpointDto, ProviderDto, ProviderSettings, RecentModelPairDto } from "../types";
import { DialogButton } from "./DialogButton";
import { dialogBody, dialogPanel } from "./dialogChrome";
import { ModelOptionsDialog } from "./ModelOptionsDialog";
import { Tooltip } from "./Tooltip";
import { useEscapeClose } from "../hooks/useEscapeClose";
import { useFocusTrap } from "../hooks/useFocusTrap";

function isAuthError(e: unknown): boolean {
  if (typeof e === "string") return e === "auth-required";
  if (e && typeof e === "object" && "ApiKeyRequired" in e) return true;
  return false;
}

// Model-list sort. Numeric keys sink missing values to the bottom regardless of
// direction — mirrors the TUI models picker.
type SortCol = "name" | "ctx" | "eff" | "date";
// Direction on first click of each key: name A–Z, context largest, price cheapest, date newest.
const DEFAULT_DIR: Record<SortCol, "asc" | "desc"> = {
  name: "asc",
  ctx: "desc",
  eff: "asc",
  date: "desc",
};
// The sort control doubles as the only label the headerless list has, so each
// entry says what it orders by. "price" is the EFFECTIVE price: USD per 1M
// prompt tokens at this machine's last-14-days OpenRouter workload. The raw input price is
// in the inspector beside the output price it trades against — as a list column
// it ranked a cheap-input/expensive-output model above the one that actually
// costs less to run.
const SORT_OPTS: [SortCol, string][] = [
  ["name", "name"],
  ["eff", "price"],
  ["ctx", "context"],
  ["date", "newest"],
];
const EFF_TIP =
  "USD per 1M prompt tokens at your last-14-days OpenRouter workload (cache-hit share and output ratio), at today's prices";

// The expanded upstream rows' own sort. `price` is the default and what the
// level exists for; `tok/s` is the other half of "which of these should serve
// me", which no price expresses — the cheapest card is routinely the slowest.
type ProvSortCol = "price" | "tps";
const PROV_SORT_OPTS: [ProvSortCol, string][] = [
  ["price", "price"],
  ["tps", "tok/s"],
];
const TPS_TIP = "Completion tokens per second, p50 over the gateway's last 30 minutes";

export function ProviderPanel({ sessionId, cwd, initialUrl, scope = "chat", onApplied, onClose }: {
  sessionId: string | null;
  cwd: string;
  // Pre-seed URL + catalog instead of the saved/default one (used by `/provider <url>`).
  initialUrl?: string;
  scope?: "chat" | "subagent" | "fallback" | "secondary_fallback" | "vision_proxy" | "compact";
  onApplied: (o: CommandOutcome) => void;
  onClose: () => void;
}) {
  const [url, setUrl] = useState("");
  const [currentModel, setCurrentModel] = useState("");
  const [source, setSource] = useState("");
  const [providers, setProviders] = useState<ProviderDto[]>([]);
  const [providerFilter, setProviderFilter] = useState("");
  const [recent, setRecent] = useState<RecentModelPairDto[]>([]);
  const [models, setModels] = useState<ModelDto[]>([]);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ col: SortCol; dir: "asc" | "desc" }>({ col: "name", dir: "asc" });
  const [manual, setManual] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visionLastError, setVisionLastError] = useState<string | null>(null);
  // The model the pointer is over. The inspector is driven by it, so the full
  // record — the prices the list no longer carries, the region, the release
  // date — is readable by hovering a row rather than by clicking into it.
  const [hoverModel, setHoverModel] = useState<string | null>(null);
  // The upstream row the pointer is over, when it is over one. Held as
  // (model, provider) rather than the row itself so the record renders from the
  // live list — the checkbox on that row edits the same array.
  const [hoverEndpoint, setHoverEndpoint] = useState<{ model: string; name: string } | null>(null);
  // Which key the expanded upstream rows are ordered by. Global rather than per
  // model: it is a reading preference, and two expanded models disagreeing
  // about it would be a bug to explain.
  const [provSort, setProvSort] = useState<ProvSortCol>("price");
  // Set after a chat model switch when the subagent scope points elsewhere: the
  // offer to move it too. Null = no offer pending / already answered.
  const [subagentOffer, setSubagentOffer] = useState<{
    url: string;
    model: string;
    current: { server_url: string; model: string };
  } | null>(null);
  // Set once a model switch has applied, for the scopes whose options the
  // dialog owns. The picker closes behind it rather than stacking.
  const [optionsFor, setOptionsFor] = useState<{ url: string; model: string } | null>(null);
  // Escape on the follow-up offer declines it only — the chat switch already applied.
  const escapeClose = useCallback(() => {
    setSubagentOffer(null);
    onClose();
  }, [onClose]);
  useEscapeClose(true, escapeClose);
  const containerRef = useFocusTrap(true);
  // Distinct on purpose: needKey = the catalog fetch itself 401'd (nothing to show).
  // missingKey = core says a key is required but the catalog loaded anyway (e.g. Eden
  // AI serves /v3/models unauthenticated but rejects chat) — show the key field
  // without hiding models. Gating solely on needKey let a keyless Eden AI provider
  // be selected only to fail on the first message.
  const [needKey, setNeedKey] = useState(false);
  const [missingKey, setMissingKey] = useState(false);
  const [autoCompactThreshold, setAutoCompactThreshold] = useState(0);
  const [pruneFloor, setPruneFloor] = useState("");
  // Which layer the two prefilled compaction values came from. Cleared the
  // moment the field is edited, because it then describes the draft rather
  // than the value in force.
  const [autocompactSource, setAutocompactSource] = useState<string | null>(null);
  const [pruneFloorSource, setPruneFloorSource] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState("");
  const [peakStatus, setPeakStatus] = useState<DeepSeekPeakStatus | null>(null);
  // Second level of the model tree: which model rows are expanded, and the
  // upstreams fetched for each. Keyed by model id and fetched lazily on first
  // expand — a catalog has hundreds of models and each one is its own request.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [endpoints, setEndpoints] = useState<Record<string, ModelEndpointDto[]>>({});
  const [endpointsLoading, setEndpointsLoading] = useState<Set<string>>(new Set());
  // Why a model's upstream list is empty, when it is empty because the catalog
  // could not be reached rather than because the gateway lists none. Keyed by
  // model id; an id absent here either has rows or was never asked.
  const [endpointErrors, setEndpointErrors] = useState<Record<string, string>>({});
  // The stored upstream allow-lists for the models on screen, keyed by model id.
  // An id absent from this map is unrestricted; one present with no names is
  // the opposite — the user unchecked every upstream for it. Read in bulk rather
  // than per row, because the per-model checkbox has to render for rows that
  // were never expanded and so have no catalog fetch behind them.
  const [restricted, setRestricted] = useState<Record<string, string[]>>({});
  // The anchor of a shift+click range in an expanded provider list: the last
  // row clicked without Shift. Standard list behaviour — the range runs from
  // the anchor to the row clicked and takes that row's new state.
  const [anchor, setAnchor] = useState<{ model: string; name: string } | null>(null);
  // Whether this provider routes one model id to a choice of upstreams at
  // all. Decided in core (`provider_is_gateway`); false hides every expander.
  const [isGateway, setIsGateway] = useState(false);
  // Where the provider itself is operated from. Only meaningful for a direct
  // API — a gateway's own country is not where the prompt is served, so its
  // model rows leave the cell blank and the expanded upstream rows answer
  // instead. Resolved in core (`provider_region`); display only.
  const [providerLoc, setProviderLoc] = useState<string | null>(null);

  // Re-checked on URL change + a 1min interval so a modal left open across a
  // peak/off-peak boundary doesn't show a stale warning. Decided in core; display only.
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const refresh = () => {
      deepseekPeakStatus(url)
        .then((s) => { if (!cancelled) setPeakStatus(s ?? null); })
        .catch(() => { if (!cancelled) setPeakStatus(null); });
    };
    refresh();
    const t = window.setInterval(refresh, 60_000);
    return () => { cancelled = true; window.clearInterval(t); };
  }, [url]);

  // Collapse and forget on a provider switch: a model tree belongs to the
  // gateway it was fetched from, and the rows underneath are priced by it.
  useEffect(() => {
    setExpanded(new Set());
    setEndpoints({});
    setEndpointErrors({});
    // A restriction, a range anchor, and the inspected row all belong to the
    // provider they were made against — the rows underneath are the ones it priced.
    setRestricted({});
    setAnchor(null);
    setHoverModel(null);
    setHoverEndpoint(null);
    if (!url) { setIsGateway(false); setProviderLoc(null); return; }
    let cancelled = false;
    providerIsGateway(url)
      .then((g) => { if (!cancelled) setIsGateway(!!g); })
      .catch(() => { if (!cancelled) setIsGateway(false); });
    providerRegion(url)
      .then((r) => { if (!cancelled) setProviderLoc(r ?? null); })
      .catch(() => { if (!cancelled) setProviderLoc(null); });
    return () => { cancelled = true; };
  }, [url]);

  // Ask the gateway for one model's upstreams. Only a SUCCESS writes an
  // `endpoints` entry: a cached failure would freeze a transient one for the
  // rest of the session, and the row renders the reason, so a retry has to be
  // able to clear it.
  const fetchEndpoints = useCallback((modelId: string) => {
    setEndpointErrors((prev) => {
      if (!(modelId in prev)) return prev;
      const out = { ...prev };
      delete out[modelId];
      return out;
    });
    setEndpointsLoading((prev) => new Set(prev).add(modelId));
    listModelEndpoints(url, modelId)
      .then((list) => setEndpoints((prev) => ({ ...prev, [modelId]: list ?? [] })))
      .catch((e) => setEndpointErrors((prev) => ({ ...prev, [modelId]: fmtInvokeError(e) })))
      .finally(() =>
        setEndpointsLoading((prev) => {
          const next = new Set(prev);
          next.delete(modelId);
          return next;
        }),
      );
  }, [url]);

  const toggleExpanded = useCallback((modelId: string) => {
    // Ask on the way in, never on the way out: this is one handler for both
    // directions, and a collapse must not hit the catalog.
    const opening = !expanded.has(modelId);
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(modelId)) { next.delete(modelId); return next; }
      next.add(modelId);
      return next;
    });
    if (!opening) return;
    // Fetch once per model and keep it: re-expanding a row the user is
    // comparing against another should not re-hit the catalog. A model whose
    // fetch FAILED is deliberately not in that set — re-expanding is a retry,
    // and the point of naming the reason is that it can be acted on.
    if (endpoints[modelId] || endpointsLoading.has(modelId)) return;
    fetchEndpoints(modelId);
  }, [expanded, endpoints, endpointsLoading, fetchEndpoints]);

  // Persist one model's allow-list and push it into the live agent. `null` is
  // unrestricted, stored as the ABSENCE of an entry so a gateway that adds
  // upstreams does not leave a stale list behind. `[]` is the opposite — the
  // user unchecked every upstream — and is stored, because a request the
  // gateway refuses is what that means.
  const applyAllowed = useCallback(async (modelId: string, next: string[] | null) => {
    setRestricted((prev) => {
      const out = { ...prev };
      if (next == null) delete out[modelId];
      else out[modelId] = next;
      return out;
    });
    setEndpoints((prev) => {
      // Patch only rows the catalog actually returned. This box renders on
      // every model row, expanded or not, so a click here can precede the
      // fetch — and an empty entry would read as "the gateway lists none"
      // while `toggleExpanded` takes any present entry for a fetched one,
      // leaving that row unable to ever ask for its upstreams.
      const rows = prev[modelId];
      if (rows == null) return prev;
      return {
        ...prev,
        [modelId]: rows.map((e) => ({
          ...e,
          allowed: next == null || next.includes(allowKey(e)) || next.includes(e.provider_name),
        })),
      };
    });
    try {
      const outcome = await setAllowedProviders(sessionId, url, modelId, next);
      onApplied(outcome);
    } catch (e) {
      setError(fmtInvokeError(e));
    }
  }, [sessionId, url, onApplied]);

  const toggleProvider = useCallback((modelId: string, name: string) => {
    const rows = endpoints[modelId] ?? [];
    // The stored form is an explicit list, so an unrestricted model has to be
    // materialised into "all of them" before one can be removed — otherwise
    // the first click would read as "allow only this one", the opposite of
    // what unchecking means.
    const hit = rows.find((e) => allowKey(e) === name);
    if (!hit) return;
    const state = !hit.allowed;
    // A name key selects the whole provider group; a tag key just its row.
    const byName = name === hit.provider_name;
    const on = (e: ModelEndpointDto) =>
      (byName ? e.provider_name === name : allowKey(e) === name) ? state : e.allowed;
    // Everything allowed is the same state as no restriction; store it that
    // way so the entry disappears rather than pinning a list that goes stale
    // as the gateway adds upstreams. An empty list is NOT that state — it is
    // every upstream ruled out — so it is stored as it stands.
    applyAllowed(modelId, rows.every(on) ? null : buildAllowed(rows, on));
  }, [endpoints, applyAllowed]);

  // The per-model box: checked when nothing is ruled out, dashed when some
  // upstreams are, unchecked when every one is. One click fills it — "select
  // all" is the only thing that makes a half-checked box consistent with one
  // click — and clicking a full box empties it.
  const toggleModel = useCallback((modelId: string) => {
    applyAllowed(modelId, restricted[modelId] == null ? [] : null);
  }, [restricted, applyAllowed]);

  // A click on one provider row. A plain click toggles it and becomes the
  // anchor a later shift+click extends from; a shift+click applies the clicked
  // row's new state across the span from the anchor to it, which is how the
  // bulk of a 21-upstream list is deselected in one gesture.
  const clickProvider = useCallback((modelId: string, name: string, extend: boolean) => {
    // The same order the rows are rendered in, or the range a shift+click
    // paints would not be the range on screen.
    const rows = sortRows(endpoints[modelId] ?? [], provSort);
    const at = (n: string | null) => (n == null ? -1 : rows.findIndex((e) => allowKey(e) === n));
    const target = at(name);
    const from = anchor?.model === modelId ? at(anchor.name) : -1;
    if (!extend || from === -1 || target === -1) {
      setAnchor({ model: modelId, name });
      toggleProvider(modelId, name);
      return;
    }
    const [lo, hi] = from <= target ? [from, target] : [target, from];
    const state = !rows[target].allowed;
    const on = (e: ModelEndpointDto) => (rows.indexOf(e) >= lo && rows.indexOf(e) <= hi ? state : e.allowed);
    applyAllowed(modelId, rows.every(on) ? null : buildAllowed(rows, on));
  }, [anchor, endpoints, applyAllowed, toggleProvider, provSort]);

  async function loadModels(u: string) {
    setLoading(true);
    setError(null);
    setNeedKey(false);
    // Ask core up front rather than inferring from the catalog response; best-effort.
    providerNeedsKey(u)
      .then(setMissingKey)
      .catch(() => setMissingKey(false));
    try {
      const list = await listModels(u);
      setModels(list);
      loadRestricted(u, list);
    } catch (e) {
      if (isAuthError(e)) setNeedKey(true);
      else setError(fmtInvokeError(e));
      setModels([]);
    } finally {
      setLoading(false);
    }
  }

  // The stored allow-lists behind the per-model checkbox. Best-effort: a panel
  // that cannot read them still switches models, it just cannot say which ones
  // are restricted — and it must never show the previous provider's answer, so
  // a failure clears the map rather than leaving it standing.
  function loadRestricted(u: string, list: ModelDto[]) {
    if (list.length === 0) {
      setRestricted({});
      return;
    }
    listAllowedProviders(u, list.map((m) => m.id))
      .then((map) => setRestricted(map ?? {}))
      .catch(() => setRestricted({}));
  }

  useEffect(() => {
    let cancelled = false;
    // scope -> the matching get_*_settings wrapper; every branch returns
    // the same ProviderSettings shape (verified by the generated bridge).
    const getSettings: () => Promise<ProviderSettings> =
      scope === "subagent" ? () => getSubagentSettings(cwd)
      : scope === "fallback" ? () => getFallbackSettings(cwd)
      : scope === "secondary_fallback" ? () => getSecondaryFallbackSettings(cwd)
      : scope === "vision_proxy" ? () => getVisionProxySettings(cwd)
      : scope === "compact" ? () => getCompactSettings(cwd)
      : () => getProviderSettings(cwd);
    getSettings()
      .then((s) => {
        if (cancelled) return;
        // currentModel/source reflect the saved provider; URL/catalog follow initialUrl if given.
        setCurrentModel(s.model);
        setSource(s.source);
        if (scope === "compact") {
          setAutoCompactThreshold(s.autocompact_threshold ?? 0);
          setPruneFloor(s.prune_floor_tokens != null ? String(s.prune_floor_tokens) : "");
          setAutocompactSource(s.autocompact_source ?? null);
          setPruneFloorSource(s.prune_floor_source ?? null);
        }
        if (scope === "vision_proxy") setVisionLastError(s.vision_last_error ?? null);
        const seed = initialUrl && initialUrl.length > 0 ? initialUrl : s.server_url;
        setUrl(seed);
        // Always surface the active/seed URL even if it's neither preconfigured nor saved.
        listProviders()
          .then((list) => {
            if (cancelled) return;
            const merged = list.some((p) => p.url === seed)
              ? list
              : [{ name: null, url: seed }, ...list];
            setProviders(merged);
          })
          .catch(() => {
            if (!cancelled) setProviders([{ name: null, url: seed }]);
          });
        // Non-fatal: the modal works fine without recents (e.g. first launch).
        listRecentModelPairs()
          .then((pairs) => { if (!cancelled) setRecent(pairs ?? []); })
          .catch(() => { if (!cancelled) setRecent([]); });
        return loadModels(seed);
      })
      .catch((e) => !cancelled && setError(fmtInvokeError(e)));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwd, initialUrl]);

  async function saveKey() {
    try {
      await setApiKey(url, keyInput);
      setKeyInput("");
      // Re-asks provider_needs_key, which now sees the stored key and clears missingKey.
      await loadModels(url);
    } catch (e) {
      setError(fmtInvokeError(e));
    }
  }

  function selectProvider(u: string) {
    setUrl(u);
    loadModels(u);
  }

  // One-click re-selection of a recently-used (provider, model) pair.
  function applyRecent(r: RecentModelPairDto) {
    setUrl(r.url);
    loadModels(r.url);
    apply(r.model, r.url);
  }

  // Non-chat scopes get a pinned Default row at the top of the list (and Ctrl+D
  // anywhere) that clears the scope's provider and model: the role then falls
  // back to its built-in default again.
  const defaultMeaning =
    scope === "vision_proxy" ? "images go to the main model"
    : scope === "subagent" ? "the chat model"
    : scope === "compact" ? "the chat model"
    : "disabled";

  const applyDefault = useCallback(async () => {
    try {
      let outcome: CommandOutcome;
      if (scope === "subagent") {
        outcome = await applySubagentProvider(sessionId ?? "", cwd, "", "");
      } else if (scope === "fallback") {
        outcome = await applyFallbackProvider(sessionId ?? "", cwd, "", "");
      } else if (scope === "secondary_fallback") {
        outcome = await applySecondaryFallbackProvider(sessionId ?? "", cwd, "", "");
      } else if (scope === "vision_proxy") {
        outcome = await applyVisionProxyProvider(sessionId ?? "", cwd, "", "");
      } else if (scope === "compact") {
        outcome = await applyCompactProvider(sessionId ?? "", cwd, "", "", autoCompactThreshold === 0 ? null : autoCompactThreshold, pruneFloor.trim());
      } else {
        return;
      }
      onApplied(outcome);
      onClose();
    } catch (e) {
      setError(fmtInvokeError(e));
    }
  }, [scope, sessionId, cwd, autoCompactThreshold, pruneFloor, onApplied, onClose]);

  useEffect(() => {
    if (scope === "chat") return;
    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "d") return;
      e.preventDefault();
      void applyDefault();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [scope, applyDefault]);

  async function apply(model: string, urlOverride?: string) {
    if (!model) return;
    // urlOverride lets the recents dock apply a pair from a different provider than the URL field.
    const applyUrl = urlOverride ?? url;
    try {
      let outcome: CommandOutcome;
      if (scope === "subagent") {
        outcome = await applySubagentProvider(sessionId ?? "", cwd, applyUrl, model);
      } else if (scope === "fallback") {
        outcome = await applyFallbackProvider(sessionId ?? "", cwd, applyUrl, model);
      } else if (scope === "secondary_fallback") {
        outcome = await applySecondaryFallbackProvider(sessionId ?? "", cwd, applyUrl, model);
      } else if (scope === "vision_proxy") {
        outcome = await applyVisionProxyProvider(sessionId ?? "", cwd, applyUrl, model);
      } else if (scope === "compact") {
        outcome = await applyCompactProvider(sessionId ?? "", cwd, applyUrl, model, autoCompactThreshold === 0 ? null : autoCompactThreshold, pruneFloor.trim());
      } else {
        outcome = await applyProvider(sessionId ?? "", cwd, applyUrl, model);
      }
      onApplied(outcome);
      // Subagents keep running whatever they were last pointed at, with no transcript
      // indication otherwise — so ask once, only when they differ, chat scope only
      // (other scopes are the explicit per-scope pickers).
      if (scope === "chat") {
        const sub = await currentSubagentSettings();
        if (sub && (sub.server_url !== applyUrl || sub.model !== model)) {
          setSubagentOffer({ url: applyUrl, model, current: sub });
          return; // the offer dialog owns the close from here
        }
      }
      // The per-model options dialog takes over the close for the scopes it
      // serves; the rest close as they always did.
      if (scope === "chat" || scope === "fallback" || scope === "secondary_fallback") {
        setOptionsFor({ url: applyUrl, model });
        return;
      }
      onClose();
    } catch (e) {
      setError(fmtInvokeError(e));
    }
  }

  /** The saved subagent provider/model, or null if it cannot be read. */
  async function currentSubagentSettings(): Promise<{ server_url: string; model: string } | null> {
    try {
      const s = await getSubagentSettings(cwd);
      // Unset subagent model = inherit chat model, already what's being asked about.
      return s.model ? s : null;
    } catch {
      return null;
    }
  }

  /** Accept the offer: point subagents at the model just applied. */
  async function acceptSubagentOffer() {
    if (!subagentOffer) return;
    const { url: offerUrl, model: offerModel } = subagentOffer;
    try {
      const outcome = await applySubagentProvider(sessionId ?? "", cwd, offerUrl, offerModel);
      onApplied(outcome);
    } catch (e) {
      // Chat model did switch; report the follow-up failure without failing the whole op.
      onApplied({ text: `subagent model unchanged: ${fmtInvokeError(e)}`, level: "error" });
    }
    setOptionsFor({ url: offerUrl, model: offerModel });
    setSubagentOffer(null);
  }

  // Clicking the active key toggles direction; a new key uses its default direction.
  function clickHeader(col: SortCol) {
    setSort((s) =>
      s.col === col
        ? { col, dir: s.dir === "asc" ? "desc" : "asc" }
        : { col, dir: DEFAULT_DIR[col] },
    );
  }

  const pf = providerFilter.toLowerCase();
  const shownProviders = providers.filter(
    (p) => p.url.toLowerCase().includes(pf) || (p.name?.toLowerCase().includes(pf) ?? false),
  );
  const shown = models
    .filter((m) => modelSearchText(m).includes(filter.toLowerCase()))
    .sort((a, b) => compareModels(a, b, sort.col, sort.dir));

  // The record the inspector shows. Driven by the pointer alone: a panel that
  // pre-filled itself with the current model would answer a question nobody
  // asked, and the list already marks that row.
  const inspected = models.find((m) => m.id === hoverModel) ?? null;
  const inspectedFields: [string, string][] = inspected
    ? [
        ["context", fmtCtx(inspected.context_length)],
        ...(inspected.name
          ? ([["name", inspected.name]] as [string, string][])
          : []),
        ...(inspected.canonical_id
          ? ([["canonical_id", inspected.canonical_id]] as [string, string][])
          : []),
        ["$ in /M", fmtPrice(inspected.prompt_price)],
        ["$ out /M", fmtPrice(inspected.completion_price)],
        ["$ eff /M", fmtEff(inspected.effective_price)],
        ...(inspected.cache_read_price != null
          ? ([["$ cache/M", fmtPrice(inspected.cache_read_price)]] as [string, string][])
          : []),
        ["region", isGateway ? "per upstream" : (providerLoc ?? "—")],
        ["released", fmtDate(inspected.created)],
      ]
    : [];

  // The upstream row under the pointer, resolved against the live list so the
  // allow-list state it prints is the one on screen. A provider is not a model:
  // its record carries the id it serves for context and its own figures, which
  // differ per upstream by more than price — the same id runs at 5 tok/s on one
  // and 145 on another.
  const hoveredEndpoint = hoverEndpoint
    ? ((endpoints[hoverEndpoint.model] ?? []).find(
        (e) => allowKey(e) === hoverEndpoint.name,
      ) ?? null)
    : null;
  const endpointFields: [string, string][] = hoveredEndpoint
    ? [
        ["$ in /M", fmtPrice(hoveredEndpoint.prompt_price)],
        ["$ out /M", fmtPrice(hoveredEndpoint.completion_price)],
        ["$ eff /M", fmtEff(hoveredEndpoint.effective_price)],
        ...(hoveredEndpoint.cache_read_price != null
          ? ([["$ cache/M", fmtPrice(hoveredEndpoint.cache_read_price)]] as [string, string][])
          : []),
        ["tok/s", fmtTps(hoveredEndpoint.tokens_per_second)],
        ["uptime 30m", fmtPct(hoveredEndpoint.uptime_last_30m)],
        ["context", fmtCtx(hoveredEndpoint.context_length)],
        ["quant", hoveredEndpoint.quantization ?? "—"],
        ["region", hoveredEndpoint.region ?? "—"],
        // `null` is "the gateway does not say", which is not the same answer
        // as `false` — that one cannot serve the forced-tool retry.
        ["forced tools", fmtYesNo(hoveredEndpoint.supports_required_tool_choice)],
      ]
    : [];
  const keyNote = missingKey ? (
    <div style={{ fontSize: 10, color: "var(--ui-status-waiting)", lineHeight: 1.5 }}>
      {providers.find((p) => p.url === url)?.name ?? "This provider"} needs an API key before it can serve a request.
    </div>
  ) : null;

  // The options dialog is the last step of a switch, so it renders above the
  // offer dialog and the picker both.
  if (optionsFor) {
    return (
      <ModelOptionsDialog
        sessionId={sessionId}
        cwd={cwd}
        serverUrl={optionsFor.url}
        model={optionsFor.model}
        scope={scope === "fallback" ? "fallback" : scope === "secondary_fallback" ? "secondary_fallback" : "chat"}
        onApplied={onApplied}
        onClose={onClose}
      />
    );
  }

  // Replaces the panel body rather than stacking: the model list is already
  // stale (switch happened), and a dialog over a live list invites clicking it.
  if (subagentOffer) {
    return (
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Switch subagent model"
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(0,0,0,0.55)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 20,
        }}
      >
        <div
          style={{
            ...dialogPanel("85%", "90%"),
            width: "min(560px, 90%)",
            background: "var(--chrome-bg-surface)",
            border: "1px solid var(--chrome-border)",
            borderRadius: 8,
            padding: 16,
            fontFamily: "var(--ui-mono)",
            fontSize: 12,
            color: "var(--ui-text-primary)",
          }}
        >
          <div style={{ flexShrink: 0, fontSize: 14, fontWeight: 600 }}>Switch the subagent model too?</div>
          <div style={{ ...dialogBody({ color: "var(--ui-control-surface)", lineHeight: 1.5 }) }}>
            Subagents are still on <strong>{subagentOffer.current.model}</strong>
            {subagentOffer.current.server_url !== subagentOffer.url && (
              <> ({subagentOffer.current.server_url})</>
            )}
            . Point them at <strong>{subagentOffer.model}</strong> as well?
          </div>
          <div style={{ flexShrink: 0, display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button
              onClick={() => {
                setOptionsFor({ url: subagentOffer.url, model: subagentOffer.model });
                setSubagentOffer(null);
              }}
              style={{
                background: "transparent",
                border: "1px solid var(--chrome-border)",
                borderRadius: 4,
                padding: "6px 14px",
                color: "var(--ui-text-primary)",
                cursor: "pointer",
                fontFamily: "var(--ui-mono)",
                fontSize: 12,
              }}
            >
              Keep {subagentOffer.current.model}
            </button>
            <button
              data-autofocus
              onClick={acceptSubagentOffer}
              style={{
                background: "var(--ui-accent)",
                border: "1px solid transparent",
                borderRadius: 4,
                padding: "6px 14px",
                color: "var(--ui-text-primary)",
                cursor: "pointer",
                fontFamily: "var(--ui-mono)",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              Switch both
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-label="Provider settings"
      onMouseDown={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 20,
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          ...dialogPanel("85%", "95%"),
          width: "95%",
          background: "var(--chrome-bg-surface)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 8,
          fontFamily: "var(--ui-mono)",
          color: "var(--ui-text-primary)",
        }}
      >
        <div style={{ flexShrink: 0, display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "12px 16px", borderBottom: "1px solid var(--chrome-border)" }}>
          <span style={{ display: "flex", alignItems: "baseline", gap: 12, minWidth: 0 }}>
            <span style={{ fontSize: 14, fontWeight: 600, flexShrink: 0 }}>{scope === "subagent" ? "Subagent provider & model" : scope === "fallback" ? "Fallback provider & model" : scope === "secondary_fallback" ? "Secondary fallback provider & model" : scope === "vision_proxy" ? "Vision proxy provider & model" : scope === "compact" ? "Compaction provider & model" : "Model & Provider"}</span>
            {/* The line the middle column used to carry, now the header's subtitle. */}
            <span style={{ fontSize: 11, color: "var(--ui-text-dim)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {scope === "secondary_fallback" ? (
                <>
                  Secondary fallback: <span style={{ color: "var(--ui-status-favorite)" }}>{currentModel || "not set (disabled)"}</span>
                </>
              ) : scope === "fallback" ? (
                <>
                  Fallback: <span style={{ color: "var(--ui-status-favorite)" }}>{currentModel || "not set (disabled)"}</span>
                </>
              ) : scope === "subagent" ? (
                <>
                  Subagent: <span style={{ color: "var(--ui-status-favorite)" }}>{currentModel || "using normal chat model"}</span>
                </>
              ) : scope === "vision_proxy" ? (
                <>
                  Vision proxy: <span style={{ color: "var(--ui-status-favorite)" }}>{currentModel || "not set (images sent directly)"}</span>
                </>
              ) : scope === "compact" ? (
                <>
                  Compaction: <span style={{ color: "var(--ui-status-favorite)" }}>{currentModel || "using normal chat model"}</span>
                </>
              ) : (
                <>
                  current model: <span style={{ color: "var(--ui-status-favorite)" }}>{currentModel || "(session default)"}</span>
                </>
              )}
            </span>
          </span>
          <DialogButton onClick={onClose} bg="var(--ui-control-surface)" style={{ padding: "4px 10px", fontWeight: 600, flexShrink: 0 }}>✕</DialogButton>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: "flex" }}>

        {/* ── rail: providers, the add-provider URL, recents docked under it ── */}
        <div
          style={{
            width: 196,
            flexShrink: 0,
            borderRight: "1px solid var(--chrome-border)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
            padding: 10,
          }}
        >
          <span style={railLabel}>
            Providers <span style={{ color: "var(--ui-text-dim)", fontWeight: 400 }}>({source})</span>
          </span>
          <input
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            style={{ ...input, flex: "0 0 auto", width: "100%", boxSizing: "border-box" }}
            placeholder="search providers…"
          />
          <div style={{ flex: "1 1 auto", minHeight: 60, overflowY: "auto", border: "1px solid var(--chrome-border)", borderRadius: 6 }}>
            {shownProviders.length === 0 && (
              <div style={{ padding: 8, color: "var(--ui-text-dim)", fontSize: 12 }}>no providers</div>
            )}
            {shownProviders.map((p) => (
              <div
                key={p.url}
                onClick={() => selectProvider(p.url)}
                style={{
                  padding: "6px 10px",
                  cursor: "pointer",
                  fontSize: 12,
                  display: "flex",
                  flexDirection: "column",
                  gap: 1,
                  borderBottom: "1px solid var(--chrome-border)",
                  background: p.url === url ? "var(--chrome-border)" : "transparent",
                }}
              >
                <span style={{ color: "var(--ui-text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name ?? p.url}</span>
                {p.name && (
                  <span style={{ color: "var(--ui-text-dim)", fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.url}</span>
                )}
              </div>
            ))}
          </div>

          {/* The URL field is the add-a-provider affordance; the list above it is
              the providers already known. The blurb that used to sit here is
              behind the label's tooltip — it is read once, not every open. */}
          <Tooltip content="Any OpenAI-compatible server. A local llama-server at http://localhost:8080 needs no API key — start it with llama-server --jinja. Hosted providers (DeepSeek, OpenRouter, …) need a key, asked for only when one is required.">
            <span style={{ ...railLabel, marginTop: 2 }}>Add provider</span>
          </Tooltip>
          <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              style={{ ...input, minWidth: 0 }}
              placeholder="http://localhost:8080"
            />
            <DialogButton onClick={() => loadModels(url)} bg="var(--ui-accent-primary)">Reload</DialogButton>
          </div>

          <div
            style={{
              flex: "0 1 auto",
              minHeight: 0,
              maxHeight: 168,
              display: "flex",
              flexDirection: "column",
              borderTop: "1px solid var(--chrome-border)",
              paddingTop: 6,
            }}
          >
            <span style={{ ...railLabel, marginBottom: 5 }}>Recent</span>
            <div style={{ ...dialogBody({ display: "flex", flexDirection: "column", gap: 1 }) }}>
              {recent.length === 0 && (
                <span style={{ fontSize: 11, color: "var(--ui-text-dim)", padding: "4px 0" }}>no recent models</span>
              )}
              {recent.map((r) => (
                <Tooltip key={`${r.url} ${r.model}`} content={`${r.model} @ ${r.url}`}>
                  <div
                    onClick={() => applyRecent(r)}
                    style={{
                      cursor: "pointer",
                      padding: "5px 8px",
                      borderRadius: 4,
                      borderBottom: "1px solid var(--chrome-border)",
                      background: r.url === url && r.model === currentModel ? "var(--chrome-border)" : "transparent",
                    }}
                  >
                    <div style={{ color: "var(--ui-accent-primary)", fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.model}</div>
                    <div style={{ color: "var(--ui-text-dim)", fontSize: 10, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.url}</div>
                  </div>
                </Tooltip>
              ))}
            </div>
          </div>
        </div>

        {/* ── the list: name + released/region, context, price ── */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", padding: "12px 14px", borderRight: "1px solid var(--chrome-border)" }}>

        {peakStatus?.is_deepseek && (peakStatus.peak || peakStatus.approaching) && (
          <div
            style={{
              fontSize: 11,
              color: "var(--ui-status-error)",
              background: "var(--ui-danger-bg)",
              border: "1px solid var(--ui-status-error)",
              borderRadius: 4,
              padding: "6px 10px",
              marginBottom: 8,
              whiteSpace: "pre-wrap",
              flexShrink: 0,
            }}
          >
            {peakStatus.peak
              ? `⚠ DeepSeek peak-hour pricing is active — it's ${peakStatus.utc_hour}:00 UTC. Peak hours: 01:00–04:00 & 06:00–10:00 UTC; off-peak is 2× cheaper.`
              : `⚠ DeepSeek peak-hour pricing starts in ${peakStatus.minutes_until_peak} min (${peakStatus.utc_hour}:00 UTC). Peak hours: 01:00–04:00 & 06:00–10:00 UTC; off-peak is 2× cheaper.`}
          </div>
        )}

        {scope === "compact" && <div style={{ flexShrink: 0 }}>
        <label style={lbl}>AUTO COMPACT AT THIS PERCENTAGE</label>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
          <input
            type="range"
            min={0}
            max={99}
            step={1}
            value={autoCompactThreshold}
            onChange={(e) => { setAutoCompactThreshold(Number(e.target.value)); setAutocompactSource(null); }}
            style={{ flex: 1, accentColor: "var(--ui-accent-primary)" }}
            aria-label="Auto-compact percentage"
          />
          <span style={{ fontSize: 11, color: "var(--ui-text-secondary)", minWidth: 30 }}>
            {autoCompactThreshold === 0 ? "Off" : `${autoCompactThreshold}%`}
          </span>
          {autocompactSource && (
            <span style={{ fontSize: 10, color: "var(--ui-text-muted)" }}>({autocompactSource})</span>
          )}
        </div>
        <div style={{ fontSize: 10, color: "var(--ui-text-muted)", marginBottom: 8 }}>
          {autoCompactThreshold > 0
            ? `Auto compact fires when conversation reaches ${autoCompactThreshold}% of context length`
            : "Auto compact is disabled"}
        </div>
        <label style={lbl}>PRUNE FLOOR (TOKENS)</label>
        <input
          value={pruneFloor}
          onChange={(e) => { setPruneFloor(e.target.value); setPruneFloorSource(null); }}
          style={{ ...input, width: "100%", boxSizing: "border-box", marginBottom: 8 }}
          placeholder="48000, 48k, or off — blank = built-in default"
        />
        {/* Blank-floor figures: the agent's prune floor token constants */}
        <div style={{ fontSize: 10, color: "var(--ui-text-muted)", marginBottom: 8 }}>
          {pruneFloor
            ? `${pruneFloor} tokens${pruneFloorSource ? ` (${pruneFloorSource})` : ""}`
            : "Blank = built-in default: 48k absolute floor, 150k when the model has a known context window"}
        </div>
        </div>}

        {(needKey || missingKey) && (
          <div style={{ marginBottom: 8, flexShrink: 0 }}>
            <label style={lbl}>
              {needKey
                ? "API key required for this provider"
                : "API key required to send messages to this provider"}
            </label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                type="password"
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                style={input}
                placeholder="sk-…"
              />
              <DialogButton onClick={saveKey} bg="var(--ui-accent-primary)">Save key</DialogButton>
            </div>
          </div>
        )}

        {error && (
          <div style={{ fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8, whiteSpace: "pre-wrap", flexShrink: 0 }}>{error}</div>
        )}

        {visionLastError && (
          <div style={{ fontSize: 11, color: "var(--ui-status-error)", marginBottom: 8, whiteSpace: "pre-wrap", flexShrink: 0 }}>
            Last vision-proxy failure: {visionLastError}
          </div>
        )}

        {!needKey && (
          <div style={{ display: "flex", gap: 6, marginBottom: 8, flexShrink: 0 }}>
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              style={{ ...input, minWidth: 0 }}
              placeholder="search models…"
            />
            {/* The only label the headerless list has: each entry names what it orders by. */}
            <div style={{ display: "flex", border: "1px solid var(--chrome-border)", borderRadius: 6, overflow: "hidden", flexShrink: 0 }}>
              {SORT_OPTS.map(([col, label]) => (
                <button
                  key={col}
                  onClick={() => clickHeader(col)}
                  style={{
                    background: sort.col === col ? "var(--chrome-border)" : "transparent",
                    border: "none",
                    borderRight: "1px solid var(--chrome-border)",
                    color: sort.col === col ? "var(--ui-text-primary)" : "var(--ui-text-dim)",
                    fontFamily: "var(--ui-mono)",
                    fontSize: 11,
                    padding: "6px 9px",
                    cursor: "pointer",
                    fontWeight: sort.col === col ? 600 : 400,
                  }}
                >
                  <Tooltip content={col === "eff" ? EFF_TIP : `sort by ${label}`}>
                    {label}
                    {sort.col === col ? (sort.dir === "asc" ? " ▲" : " ▼") : ""}
                  </Tooltip>
                </button>
              ))}
            </div>
          </div>
        )}

          <div style={{ ...dialogBody({ border: "1px solid var(--chrome-border)", borderRadius: 6 }) }}>
          {loading && <div style={{ padding: 10, color: "var(--ui-text-dim)", fontSize: 12 }}>loading…</div>}
          {!loading && !needKey && scope !== "chat" && (
            <div
              data-testid="model-row-default"
              onClick={() => void applyDefault()}
              title="Ctrl+D also clears this role's provider and model"
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 6,
                padding: "7px 10px",
                cursor: "pointer",
                fontSize: 12,
                borderBottom: "1px solid var(--chrome-border)",
                color: "var(--ui-text-primary)",
              }}
            >
              Default — {defaultMeaning}
              <span style={{ marginLeft: "auto", fontSize: 10, color: "var(--ui-text-dim)" }}>Ctrl+D</span>
            </div>
          )}
          {!loading && shown.length === 0 && !needKey && (
            <div style={{ padding: 10, color: "var(--ui-text-dim)", fontSize: 12 }}>no models</div>
          )}
          {!loading && shown.length > 0 && shown.map((m) => {
            const open = expanded.has(m.id);
            const rows = endpoints[m.id];
            return (
            <div key={m.id}>
            <Tooltip content={modelLabel(m)} style={{ display: "block", width: "100%" }}>
            <div
              data-testid={`model-row-${m.id}`}
              // The inspector follows the pointer; it is the only place the
              // prices the list dropped, the region and the release date live.
              onMouseEnter={() => setHoverModel(m.id)}
              onMouseLeave={() => setHoverModel((h) => (h === m.id ? null : h))}
              // The expander and the select-all box are click targets of their
              // own; neither may also switch the model.
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("[data-expander], [data-model-check]")) return;
                apply(m.id);
              }}
              style={{
                display: "flex",
                alignItems: "baseline",
                gap: 6,
                padding: "7px 10px",
                cursor: "pointer",
                fontSize: 12,
                borderBottom: "1px solid var(--chrome-border)",
                background:
                  m.id === currentModel ? "var(--chrome-border)"
                  : m.id === hoverModel ? "var(--ui-hover-bg)"
                  : "transparent",
              }}
            >
              {/* One box for every upstream behind this model: checked when
                  none is ruled out, dashed when some are, unchecked when all
                  of them are. Leftmost, so "every upstream / no upstream" is
                  one click on the thing you are already looking at. Only a
                  gateway has upstreams to choose between. */}
              {isGateway ? (
                <input
                  type="checkbox"
                  data-model-check=""
                  checked={restricted[m.id] == null}
                  ref={(el) => {
                    // React has no `indeterminate` prop, so a partly allowed
                    // model has to say so through the DOM or the box reads as
                    // fully checked.
                    if (el) el.indeterminate = (restricted[m.id]?.length ?? 0) > 0;
                  }}
                  onClick={(ev) => { ev.stopPropagation(); toggleModel(m.id); }}
                  onChange={() => {}}
                  aria-label={`all providers for ${m.id}`}
                  title="select or deselect every upstream provider for this model"
                  style={{ flex: "0 0 auto", margin: 0 }}
                />
              ) : null}
              {/* Own click target: expanding a model to compare its upstreams
                  must not also switch to it. */}
              {isGateway ? (
                <span
                  role="button"
                  data-expander=""
                  aria-label={open ? `collapse ${m.id}` : `expand ${m.id}`}
                  aria-expanded={open}
                  onClick={(e) => { e.stopPropagation(); toggleExpanded(m.id); }}
                  style={{
                    cursor: "pointer",
                    color: "var(--ui-text-muted)",
                    // A 9px glyph is not a hit target: give it a full-row strip
                    // to itself so a near miss expands, not applies.
                    alignSelf: "stretch",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 18,
                    flex: "0 0 auto",
                    fontSize: 10,
                  }}
                >
                  {open ? "▼" : "▶"}
                </span>
              ) : null}
              <span style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
                <span style={{ color: "var(--ui-accent-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{modelLabel(m)}</span>
                <span style={{ color: "var(--ui-text-dim)", fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {fmtDate(m.created)} · {isGateway ? "—" : (providerLoc ?? "—")}
                </span>
              </span>
              <span style={{ ...numCell, flex: "0 0 auto", minWidth: 44 }}>{fmtCtx(m.context_length)}</span>
              <span style={{ ...numCell, flex: "0 0 auto", minWidth: 62, color: "var(--ui-text-primary)" }}>{fmtEff(m.effective_price)}</span>
            </div>
            </Tooltip>
            {open && (
              <div style={{ background: "var(--chrome-bg-deep)", borderBottom: "1px solid var(--chrome-border)" }}>
                {endpointsLoading.has(m.id) && (
                  <div style={{ fontSize: 11, color: "var(--ui-text-muted)", padding: "4px 10px 4px 34px" }}>
                    loading providers…
                  </div>
                )}
                {/* Two ways an expanded row has nothing to list, and they
                    are not the same answer: the gateway listed none, or
                    the catalog could not be reached. Both used to read as
                    "no upstream providers listed" — a claim about the
                    gateway, made over a network failure. */}
                {endpointErrors[m.id] != null && !endpointsLoading.has(m.id) && (
                  <div style={{ fontSize: 11, color: "var(--ui-status-error)", padding: "4px 10px 4px 34px", display: "flex", alignItems: "center", gap: 8 }}>
                    <span>could not list upstreams: {endpointErrors[m.id]}</span>
                    <DialogButton onClick={() => fetchEndpoints(m.id)} bg="var(--ui-control-surface)" style={{ padding: "1px 8px", fontSize: 11 }}>retry</DialogButton>
                  </div>
                )}
                {rows != null && rows.length === 0 && !endpointsLoading.has(m.id) && endpointErrors[m.id] == null && (
                  <div style={{ fontSize: 11, color: "var(--ui-text-muted)", padding: "4px 10px 4px 34px" }}>
                    the gateway lists no upstreams for this id
                  </div>
                )}
                {/* The rows arrive in the gateway's own routing order, so this
                    is a real reordering. It sits above the rows it orders
                    rather than beside the model list's control, which orders a
                    different level. */}
                {rows != null && rows.length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 10px 2px 34px" }}>
                    <span style={{ fontSize: 10, color: "var(--ui-text-muted)" }}>sort</span>
                    <div style={{ display: "flex", border: "1px solid var(--chrome-border)", borderRadius: 4, overflow: "hidden" }}>
                      {PROV_SORT_OPTS.map(([col, label]) => (
                        <Tooltip key={col} content={col === "tps" ? TPS_TIP : "cheapest upstream first"}>
                          <button
                            onClick={() => setProvSort(col)}
                            style={{
                              background: provSort === col ? "var(--chrome-border)" : "transparent",
                              border: "none",
                              borderRight: "1px solid var(--chrome-border)",
                              color: provSort === col ? "var(--ui-text-primary)" : "var(--ui-text-dim)",
                              fontFamily: "var(--ui-mono)",
                              fontSize: 10,
                              padding: "2px 8px",
                              cursor: "pointer",
                              fontWeight: provSort === col ? 600 : 400,
                            }}
                          >
                            {label}
                          </button>
                        </Tooltip>
                      ))}
                    </div>
                  </div>
                )}
                {sortRows(rows ?? [], provSort).map((e) => {
                  const noTools = e.supports_required_tool_choice === false;
                  return (
                    <Tooltip
                      key={allowKey(e)}
                      content={[
                        e.quantization ? `quantization ${e.quantization}` : null,
                        e.context_length ? `context ${fmtCtx(e.context_length)}` : null,
                        e.uptime_last_30m != null ? `uptime 30m ${Math.round(e.uptime_last_30m)}%` : null,
                        e.region ? `region ${e.region}` : "publishes no location",
                        noTools ? "does not support forced tool calls" : null,
                      ].filter(Boolean).join(" · ")}
                      style={{ display: "block", width: "100%" }}
                    >
                    <label
                      // The inspector follows the pointer here too: an upstream
                      // is a different product at a different price and a
                      // different speed, and its own record is what answers
                      // "should this one serve me".
                      onMouseEnter={() => setHoverEndpoint({ model: m.id, name: allowKey(e) })}
                      onMouseLeave={() =>
                        setHoverEndpoint((h) =>
                          h && h.model === m.id && h.name === allowKey(e) ? null : h,
                        )
                      }
                      onClick={(ev) => {
                        // A shift-click is the range gesture wherever on the
                        // row it lands. On the box itself the input's own
                        // handler has already run; anywhere else the label
                        // would forward a modifier-less click and toggle one
                        // row instead, so take it here and cancel that.
                        if (!ev.shiftKey) return;
                        if ((ev.target as HTMLElement).tagName === "INPUT") return;
                        ev.preventDefault();
                        clickProvider(m.id, allowKey(e), true);
                      }}
                      style={{
                        display: "flex",
                        alignItems: "baseline",
                        gap: 8,
                        padding: "5px 10px 5px 34px",
                        fontSize: 11,
                        cursor: "pointer",
                        opacity: e.allowed ? 1 : 0.45,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={e.allowed}
                        // `onClick` rather than `onChange`: a range select
                        // needs the modifier, which `onChange` cannot see.
                        onClick={(ev) => clickProvider(m.id, allowKey(e), ev.shiftKey)}
                        onChange={() => {}}
                        aria-label={`${m.id} ${e.provider_name}${e.variant ? ` ${e.variant}` : ""}`}
                        style={{ flex: "0 0 auto" }}
                      />
                      {/* Headerless, so each figure names its own unit — the
                          columns it used to align to are gone. */}
                      <span style={{ flex: "1 1 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {e.provider_name}
                          {e.variant && <span style={{ color: "var(--ui-text-muted)" }}> · {e.variant}</span>}
                          {noTools && (
                            <Tooltip content="no forced tool calls">
                              <span style={{ color: "var(--ui-status-warn)" }}> ⚠</span>
                            </Tooltip>
                          )}
                        </span>
                        <span style={{ color: "var(--ui-text-dim)", fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {[
                            fmtCtx(e.context_length),
                            `${fmtRate(e.prompt_price)} in`,
                            `${fmtRate(e.completion_price)} out`,
                            `${fmtEff(e.effective_price)} eff`,
                            e.uptime_last_30m == null ? null : `${Math.round(e.uptime_last_30m)}% up`,
                          ].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      {/* Headerless like every other figure here, so the cell
                          carries its own unit. Dim rather than blank when
                          unknown: "not measured" and "slow" are different
                          answers, and only one of them is a reason to route
                          elsewhere. */}
                      <span
                        style={{
                          ...numCell,
                          flex: "0 0 auto",
                          minWidth: 46,
                          color: e.tokens_per_second == null ? "var(--ui-text-dim)" : "var(--ui-text-primary)",
                        }}
                      >
                        {fmtTps(e.tokens_per_second, true)}
                      </span>
                      <span
                        style={{
                          ...numCell,
                          flex: "0 0 auto",
                          minWidth: 34,
                          // Muted when known, warned when not: under a data
                          // sovereignty rule an upstream that publishes no
                          // location is refused, so a blank cell is a
                          // verdict rather than missing decoration.
                          color: e.region ? "var(--ui-text-muted)" : "var(--ui-status-warn)",
                        }}
                      >
                        {e.region ?? "—"}
                      </span>
                    </label>
                    </Tooltip>
                  );
                })}
              </div>
            )}
            </div>
            );
          })}
        </div>

          <div style={{ display: "flex", gap: 6, marginTop: 8, flexShrink: 0 }}>
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              style={input}
              placeholder="or type a model id…"
            />
            <DialogButton
              onClick={() => apply(manual.trim() || currentModel)}
              disabled={!manual.trim() && !currentModel}
              bg="var(--ui-status-favorite)"
            >
              Apply
            </DialogButton>
          </div>
        </div>

        {/* ── inspector: the record for the row under the pointer ── */}
        <div
          aria-label="Row detail"
          style={{
            width: 240,
            flexShrink: 0,
            background: "var(--chrome-bg-deep)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
            padding: 12,
            overflowY: "auto",
          }}
        >
          {hoveredEndpoint && hoverEndpoint ? (
            <>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, wordBreak: "break-word" }}>{hoveredEndpoint.provider_name}</div>
                <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginTop: 3, wordBreak: "break-all" }}>{hoverEndpoint.model}</div>
              </div>
              <RecordTable fields={endpointFields} />
              <div
                style={{
                  fontSize: 10,
                  color: hoveredEndpoint.allowed ? "var(--ui-text-dim)" : "var(--ui-status-warn)",
                  lineHeight: 1.5,
                }}
              >
                {hoveredEndpoint.allowed
                  ? "May serve this model — uncheck the row to route around it."
                  : "Unchecked: this upstream will not serve this model."}
              </div>
              {keyNote}
              <ApplyFooter onClick={() => apply(hoverEndpoint.model)} />
            </>
          ) : inspected ? (
            <>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, wordBreak: "break-word" }}>{modelLabel(inspected)}</div>
                <div style={{ fontSize: 10, color: "var(--ui-text-dim)", marginTop: 3, wordBreak: "break-all" }}>{url}</div>
              </div>
              <RecordTable fields={inspectedFields} />
              {isGateway && (
                <div style={{ fontSize: 10, color: "var(--ui-text-dim)", lineHeight: 1.5 }}>
                  A gateway routes this id to several upstreams. Expand the row to choose which may serve it.
                </div>
              )}
              {keyNote}
              <ApplyFooter onClick={() => apply(inspected.id)} />
            </>
          ) : (
            <div style={{ fontSize: 11, color: "var(--ui-text-dim)", margin: "auto", textAlign: "center", lineHeight: 1.6 }}>
              Hover a model or an upstream row to see its full record.
            </div>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}

// The inspector's key/value table. One component for both records, so a model's
// and an upstream's cannot drift apart in padding or borders.
function RecordTable({ fields }: { fields: [string, string][] }) {
  return (
    <div style={{ border: "1px solid var(--chrome-border)", borderRadius: 6, overflow: "hidden" }}>
      {fields.map(([k, v], i) => (
        <div
          key={k}
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 10,
            padding: "5px 9px",
            fontSize: 11,
            borderBottom: i < fields.length - 1 ? "1px solid var(--chrome-border)" : "none",
          }}
        >
          <span style={{ color: "var(--ui-text-dim)", fontSize: 10 }}>{k}</span>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
}

// The inspector's action. Whichever record is showing, the thing that can be
// applied is the model — an upstream is not selectable on its own.
function ApplyFooter({ onClick }: { onClick: () => void }) {
  return (
    <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
      <DialogButton onClick={onClick} bg="var(--ui-status-favorite)" style={{ width: "100%" }}>
        Apply this model
      </DialogButton>
      <div style={{ fontSize: 10, color: "var(--ui-text-dim)", textAlign: "center", lineHeight: 1.5 }}>
        Clicking a row applies it directly.
      </div>
    </div>
  );
}

const lbl: React.CSSProperties = { fontSize: 11, color: "var(--ui-text-secondary)", marginBottom: 4, display: "block" };
const railLabel: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  color: "var(--ui-text-secondary)",
  flexShrink: 0,
};
const input: React.CSSProperties = {
  flex: 1,
  background: "var(--chrome-bg-deep)",
  color: "var(--ui-text-primary)",
  border: "1px solid var(--chrome-border)",
  borderRadius: 6,
  padding: "6px 8px",
  fontFamily: "var(--ui-mono)",
  fontSize: 12,
  outline: "none",
};

// A right-aligned figure. The list is headerless, so callers carry their own
// unit rather than relying on a column above them.
const numCell: React.CSSProperties = {
  color: "var(--ui-text-dim)",
  textAlign: "right",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
  fontVariantNumeric: "tabular-nums",
};

// The expanded rows' order. Price is the default and the reason this level
// exists; throughput is the other half of "which of these should serve me",
// which no price expresses — the cheapest card is routinely the slowest. The
// gateway returns its own routing order, so either key is a real reordering.
// A missing figure sinks, and ties break by name so the order is stable across
// refetches.
const allowKey = (e: ModelEndpointDto) => e.allow_key ?? e.provider_name;

// Per-row on/off -> allow-list. A fully-on provider is its name; else tag keys of on rows.
function buildAllowed(rows: ModelEndpointDto[], on: (e: ModelEndpointDto) => boolean): string[] {
  const groups = new Map<string, ModelEndpointDto[]>();
  for (const e of rows) groups.set(e.provider_name, [...(groups.get(e.provider_name) ?? []), e]);
  const out: string[] = [];
  for (const [name, g] of groups) {
    if (g.every(on)) out.push(name);
    else for (const e of g) if (on(e) && allowKey(e) !== name) out.push(allowKey(e));
  }
  return out;
}

function sortRows(rows: ModelEndpointDto[], col: ProvSortCol): ModelEndpointDto[] {
  const val = (e: ModelEndpointDto) =>
    col === "tps" ? e.tokens_per_second : e.effective_price;
  return [...rows].sort((a, b) => {
    const av = val(a), bv = val(b);
    if (av == null && bv == null) return a.provider_name.localeCompare(b.provider_name);
    if (av == null) return 1;
    if (bv == null) return -1;
    if (av === bv) return a.provider_name.localeCompare(b.provider_name);
    return col === "tps" ? bv - av : av - bv;
  });
}

function fmtCtx(n: number | null): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

// USD-per-token string → "$ per 1M tokens". Mirrors the TUI's fmt_price.
function fmtPrice(s: string | null): string {
  if (s == null) return "—";
  const v = Number(s);
  if (!Number.isFinite(v)) return "—";
  if (v < 0) return "var";
  if (v === 0) return "free";
  return (v * 1_000_000).toFixed(2);
}

// The same figure with its unit attached, for a headerless row that has no
// column header to carry the "/M".
function fmtRate(s: string | null): string {
  const v = fmtPrice(s);
  return v === "—" || v === "free" || v === "var" ? v : `$${v}/M`;
}

// Effective $/M is small (≈0.01); 3 significant digits.
function fmtEff(v: number | null): string {
  if (v == null) return "—";
  if (v === 0) return "free";
  return v < 1 ? v.toPrecision(3) : v.toFixed(2);
}

// Completion tokens per second. A headerless row carries its own unit, so the
// caller says whether to print it. One decimal below 10, where the difference
// between 1 and 4 is a route worth avoiding, and whole numbers above it.
function fmtTps(v: number | null, withUnit = false): string {
  if (v == null) return "—";
  const n = v < 10 ? v.toFixed(1) : String(Math.round(v));
  return withUnit ? `${n} t/s` : n;
}

function fmtPct(v: number | null): string {
  return v == null ? "—" : `${Math.round(v)}%`;
}

// `null` is the gateway not saying, which is not the same answer as `false`.
function fmtYesNo(v: boolean | null): string {
  return v == null ? "—" : v ? "yes" : "no";
}

function fmtDate(unix: number | null): string {
  if (unix == null || unix === 0) return "—";
  const d = new Date(unix * 1000);
  return Number.isNaN(d.getTime()) ? "—" : d.toISOString().slice(0, 10);
}

// The row label: the wire id (what gets applied) plus any published human
// name and canonical id, e.g. the OpenCode Go 1214 rebuild of
// `deepseek-v4.1-flash`. Mirrors `ModelInfo::display_label` in core.
function modelLabel(m: ModelDto): string {
  let out = m.id;
  if (m.name && m.name !== m.id) out += ` — ${m.name}`;
  if (m.canonical_id && m.canonical_id !== m.id && m.canonical_id !== m.name) out += ` [${m.canonical_id}]`;
  return out;
}

// Id plus any published name/canonical id, lowercased, for the filter box.
function modelSearchText(m: ModelDto): string {
  return [m.id, m.name, m.canonical_id].filter(Boolean).join(" ").toLowerCase();
}

// Sort value for a numeric key, and whether it's missing (sunk to the bottom).
function colValue(m: ModelDto, col: SortCol): { v: number | null; bad: boolean } {
  let v: number | null;
  switch (col) {
    case "ctx":
      v = m.context_length;
      break;
    case "eff":
      v = m.effective_price;
      break;
    case "date":
      v = m.created != null && m.created > 0 ? m.created : null;
      break;
    default:
      v = null;
  }
  return { v, bad: v == null };
}

// Numeric keys honor `dir` but always sink missing rows to the bottom, tie-break on id.
function compareModels(a: ModelDto, b: ModelDto, col: SortCol, dir: "asc" | "desc"): number {
  const tie = a.id.toLowerCase().localeCompare(b.id.toLowerCase());
  if (col === "name") return dir === "asc" ? tie : -tie;
  const av = colValue(a, col);
  const bv = colValue(b, col);
  if (av.bad && bv.bad) return tie;
  if (av.bad) return 1;
  if (bv.bad) return -1;
  const cmp = av.v! - bv.v!;
  if (cmp !== 0) return dir === "asc" ? cmp : -cmp;
  return tie;
}
