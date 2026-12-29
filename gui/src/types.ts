export interface Project { cwd: string; name: string; session_count: number; last_updated_unix: number; }
/** A session whose agent is already running (`attach_session`). */
export interface AttachedSession {
  id: string;
  path: string;
  turn_active: boolean;
  plan_mode: boolean;
  auto_approve_mode: boolean;
  agent_mode: boolean;
  /** The unanswered `tool_approval_requested` event, if any. */
  approval: Record<string, unknown> | null;
}
export interface SessionInfo {
  path: string; cwd: string; id: string; model: string;
  created_unix: number; updated_unix: number;
  messages_count: number; first_user_preview: string | null; turns_count: number;
}
export interface UserPromptEntry {
  text: string;
  session_id: string;
  session_path: string;
  session_preview: string | null;
  updated_unix: number;
}
export interface SavedPrompt {
  title: string;
  text: string;
}
export interface PaginatedSessions {
  sessions: SessionInfo[];
  total_count: number;
}
export interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  is_file: boolean;
  size: number;
}
export type TabKind = "conversation" | "terminal" | "settings";
export interface Tab {
  id: string;
  kind: TabKind;
  title: string;
  fullPreview?: string;
  cwd: string;
  sessionPath?: string;
  sessionId?: string;
  /** For a terminal: the conversation tab it was opened from, so the sidebar
   *  can hang it under that session. Absent when opened from a project row. */
  parentTabId?: string;
}

/** Live state of one terminal's PTY (pty_status). `command` is the foreground
 *  job's program, null while the shell sits at its prompt. */
export interface PtyStatus {
  command: string | null;
  cwd: string | null;
}

/** `ready` = the turn finished; `approval` = a modal is blocking the agent. */
export type DesktopNotificationKind = "ready" | "approval";

export interface ShowDesktopNotificationPayload {
  session_id: string;
  cwd: string;
  kind: DesktopNotificationKind;
  /** Tool awaiting approval; null for `ready`. */
  tool: string | null;
}

export type ViewRole = "system" | "user" | "assistant" | "tool";
export interface ViewToolCall { id: string; name: string; arguments: string; }
export interface ViewMessage {
  role: ViewRole; text: string; reasoning: string | null;
  tool_calls: ViewToolCall[]; tool_call_id: string | null; images: string[];
}

export type NoticeKind =
  | "warning"
  | "rewind_done"
  | "undo_done"
  | "redo_done"
  | "loop_detected"
  | "loop_broken"
  | "context_exhausted"
  | "recovered_tool_call"
  | "tool_output_overflow";

export type WireEvent =
  | { kind: "token"; text: string }
  | { kind: "thinking"; text: string }
  | { kind: "tool_call"; id: string; name: string; arguments: string }
  | { kind: "tool_call_progress"; id: string; name: string; arguments_delta: string }
  | { kind: "tool_result"; id: string; name: string; ok: boolean; output: string }
  | { kind: "tool_progress"; id: string | null; name: string; line: string; is_stderr: boolean }
  | { kind: "tool_approval_requested"; request_id?: string; tool_name: string; arguments: string; reason: string; subagent_id: number | null; cacheable: boolean; directory_cacheable: boolean; file_cacheable: boolean; parent_dir_cacheable: boolean; binary_candidate: string | null; glob_candidate: string | null; meta: ApprovalMeta }
  | { kind: "tool_approval_expired"; request_id: string }
  | { kind: "usage"; prompt_tokens: number; completion_tokens: number; total_tokens: number; cached_prompt_tokens: number; estimated: boolean }
  | { kind: "turn_done" }
  | { kind: "background_work_ready"; jobs: number; subagents: number; reports: number }
  | { kind: "turn_complete"; index: number; prompt: string; elapsed_ms: number; tool_call_count: number; prompt_tokens: number; billed_prompt_tokens: number; billed_cache_hit_tokens: number; completion_tokens: number; prompt_cache_hit_tokens: number | null; reasoning_tokens: number | null; started_at: string; llm_wait_ms: number; tool_exec_ms: number; subagent_wait_ms: number; subagent_prompt_tokens: number; subagent_cached_prompt_tokens: number; subagent_completion_tokens: number; approval_wait_ms: number; round_trip_count: number; stale_bytes_reclaimed: number; cross_turn_cache_hits: number; cross_turn_bytes_saved: number; compaction_count: number; compaction_tokens_saved: number; provider_cache_collapse_tokens: number; provider_cache_collapses: number; retry_count: number; model: string; server_url: string; cost_cents: number | null; cost_millicents: number | null; edit_tolerant_recoveries: number; json_repairs_applied: number; json_repair_passes: [string, number][]; tool_timeouts: number; tool_errors: number; no_progress_round_trips: number; context_peak_tokens: number; turn_end_reason: string | null }
  | { kind: "peer_task_ready"; task: number }
  | { kind: "peer_task_gone"; task: number }
  | { kind: "turn_cancelled"; message: string }
  | { kind: "round_reissued"; cause: string; attempt: number; max: number }
  | { kind: "error"; message: string }
  | { kind: "turn_panicked"; message: string }
  | { kind: "api_key_required"; server_url: string; last_message: string }
  | { kind: "file_change"; path: string; edit_starts: number[] }
  | { kind: "subagent_started"; subagent_id: number; model: string }
  | { kind: "subagent_done"; subagent_id: number; prompt_tokens: number; completion_tokens: number; tool_call_count: number; elapsed_ms: number; cost_millicents?: number | null }
  | { kind: "system"; text: string }
  // Catch-all for lifecycle notices with no dedicated wire kind (undo/redo,
  // loop detection, context exhaustion). notice_kind (`kind` is taken) discriminates the subtype.
  | { kind: "notice"; notice_kind: NoticeKind; text: string }
  | { kind: "compact_started"; text: string }
  | { kind: "compact_done"; text: string; in_turn: boolean }
  | { kind: "user_echo"; text: string }
  | { kind: "mcp_status"; servers: { name: string; connected: boolean }[] }
  | { kind: "voice_interim"; text: string }
  | { kind: "voice_transcribed"; text: string }
  | { kind: "voice_submitted"; text: string }
  | { kind: "voice_level"; level: number }
  | { kind: "voice_model_download"; phase: string; downloaded?: number; total?: number; error?: string }
  | { kind: "hands_free_exited" }
  | { kind: "subagent_token"; subagent_id: number; text: string; token_estimate: number }
  | { kind: "subagent_tool_call"; subagent_id: number; name: string; arguments: string }
  | { kind: "subagent_tool_result"; subagent_id: number; name: string; ok: boolean; output: string }
  | { kind: "subagent_error"; subagent_id: number; message: string }
  | { kind: "subagent_thinking"; subagent_id: number; text: string }
  | { kind: "subagent_token_count"; subagent_id: number; prompt: number; completion: number; cost_millicents?: number | null }
  | { kind: "plan_update"; plan_id: string; task_id: string; status: string; note: string | null; description: string | null }
  | { kind: "plan_mode_changed"; enabled: boolean }
  | { kind: "auto_approve_mode_changed"; enabled: boolean }
  | { kind: "agent_mode_changed"; enabled: boolean }
  // effective = host can actually confine commands (sandbox-exec/bwrap
  // present); the indicator renders that, never `enabled`, so it never claims
  // a boundary the kernel isn't enforcing.
  | { kind: "sandbox_mode_changed"; enabled: boolean; effective: boolean; permissions: SandboxPermissions }
  | { kind: "ignored" };
// The backend emits the envelope flattened: { session_id, ...WireEvent fields }.
export type AgentEventPayload = { session_id: string } & WireEvent;

// A sortable table attached to a command outcome. `num` (when present) is the
// numeric sort key for a `numeric` column; otherwise cells sort on `text`.
export interface ReportCell { text: string; num?: number | null; }
export interface ReportColumn { key: string; label: string; numeric: boolean; }
export interface ReportTable { title?: string | null; columns: ReportColumn[]; rows: ReportCell[][]; }
/** One changed file in a /diff or /commit review. */
export interface ReviewFile {
  path: string;
  /** "A" | "M" | "D" */
  kind: string;
  before: string;
  after: string;
  binary: boolean;
  added: number;
  removed: number;
  /** Revertable hunks, computed by the backend's `git::hunks` — the same
   *  function the TUI review modal uses, so the two cannot disagree. */
  hunks: ReviewHunk[];
}

/** One revertable hunk. `afterStart`/`afterEnd` are 0-based, end-exclusive
 *  line offsets into `ReviewFile.after`. */
export interface ReviewHunk {
  header: string;
  after_start: number;
  after_end: number;
  added: number;
  removed: number;
}

// Cumulative change set from /diff, or a /commit awaiting approval. When
// `confirm` is set, the action has NOT run yet — only once confirm_command is called.
export interface Review {
  files: ReviewFile[];
  /** "commit", or absent for a plain `/diff` review. */
  confirm?: string;
  /** The commit message to echo in the approval prompt. */
  message?: string;
}

export interface CommandOutcome {
  text: string | null;
  level: string;
  tables?: ReportTable[];
  /** Panel the backend asked this front-end to open: "branch" | "models" | "theme". */
  open_panel?: string;
  review?: Review;
  // Command reached no live agent (sessions open lazily): runSlash opens one
  // and retries. Omitted for every other outcome.
  needs_session?: boolean;
}
// `gui` is optional and treated as true when absent (old mocks, GUI-local
// entries): only an explicit `false` means TUI-formatted output (UX-1).
export interface GuiCommand { name: string; description: string; read_only: boolean; gui?: boolean; }
export interface ModelDto { id: string; name?: string | null; canonical_id?: string | null; context_length: number | null; prompt_price: string | null; completion_price: string | null; cache_read_price: string | null; effective_price: number | null; created: number | null; }
export interface ProviderDto { name: string | null; url: string; }
/**
 * One upstream a gateway can route the selected model to, from
 * list_model_endpoints. Empty list = not a gateway, so nothing to choose.
 *
 * `allowed` is true for every row when the route is unrestricted, which is
 * the default — "no restriction" and "everything permitted" are the same
 * state, and the panel renders it as such.
 */
export interface ModelEndpointDto {
  provider_name: string;
  /** Allow-list entry for this row: name, or tag when the provider has several endpoints. */
  allow_key?: string;
  context_length: number | null;
  prompt_price: string | null;
  completion_price: string | null;
  cache_read_price: string | null;
  /** USD per 1M prompt tokens at this machine's last-14-days workload. */
  effective_price: number | null;
  uptime_last_30m: number | null;
  /** Completion tokens per second this upstream was measured at, p50 over
   *  OpenRouter's last 30 minutes. Null on a gateway that publishes none, and
   *  on an upstream with no sample. */
  tokens_per_second: number | null;
  quantization: string | null;
  max_completion_tokens: number | null;
  supports_required_tool_choice: boolean | null;
  supports_implicit_caching: boolean | null;
  /** Where this upstream runs, as the gateway publishes it ("US", "SG → US",
   *  "EU", "Global"); null where it publishes nothing. */
  region: string | null;
  /** Endpoint variant ("fp4/us") when the provider publishes several. */
  variant?: string | null;
  allowed: boolean;
}
export interface RecentModelPairDto { url: string; model: string; }
/** Peak-pricing status of a provider URL, from deepseek_peak_status. */
export interface DeepSeekPeakStatus {
  is_deepseek: boolean;
  peak: boolean;
  approaching: boolean;
  minutes_until_peak: number | null;
  utc_hour: number;
  utc_minute: number;
  // Always sent by the host.
  utc_weekday: number;
}
// Autocompact_threshold/prune_floor_tokens were missing here even though
// every get_*_settings command sends them (ProviderPanel.tsx's own ad-hoc
// invoke<> type already had them) — the bridge drift check caught the split.
export interface ProviderSettings { server_url: string; model: string; source: string; autocompact_threshold: number | null; prune_floor_tokens: number | null; autocompact_source?: string | null; prune_floor_source?: string | null; vision_last_error?: string | null; }
// The per-model settings dialog's DTO. Every editable field carries its source
// ("this model", "default", …) because "medium" is a different statement
// depending on whether the user chose it or is reading a built-in default.
export interface ModelOptionsDto {
  server_url: string;
  model: string;
  reasoning: string | null;
  reasoning_source: string;
  reasoning_sent_as: string | null;
  reasoning_supported: boolean;
  temperature: number;
  temperature_source: string;
  top_p: number;
  top_p_source: string;
  autocompact_threshold: number;
  autocompact_source: string;
  context_length: number | null;
  context_length_source: string;
  show_thinking: boolean | null;
  cache_price_ratio: number | null;
  vision_supported: boolean;
  vision_override: boolean | null;
  input_per_mtok: number | null;
  output_per_mtok: number | null;
  cache_read_per_mtok: number | null;
}
// An absent key means "leave it alone"; an explicit null means "clear the
// override". The two are different, which is why every field is optional.
export interface ModelOptionsPatch {
  reasoning?: string | null;
  temperature?: number | null;
  top_p?: number | null;
  autocompact_threshold?: number | null;
  show_thinking?: boolean | null;
  vision_override?: boolean | null;
}
export interface LspLanguageDto {
  id: string;
  language_id: string;
  default_binary: string;
  all_binaries: string[];
  current_override: string | null;
  active_binary: string;
  is_installed: boolean;
}
export interface BranchDto { branch_id: string; tip_id: string; message_count: number; is_active: boolean; preview: string | null; }
export interface BackgroundJobDto { id: number; command: string; status: string; exitCode: number | null; elapsedMs: number; tail: string; }
export interface McpServerDto { name: string; command: string; enabled: boolean; is_known: boolean; env: Record<string, string>; }

// Accumulated subagent output; tokens appended as they arrive (not split into
// lines, since streams can fragment mid-line) — line-splitting is display-only.
export interface SubagentOutputAccum {
  text: string;
  thinking: string; // reasoning tokens, only when the provider exposes them
  tokenCount: { prompt: number; completion: number } | null; // null until first round completes
}

/** One timestamped token-count sample for the sliding-window TPS computation. */
export interface SubagentTokenSample {
  time: number;
  count: number;
}

// Snapshot of non-live status-bar data, from status_snapshot (snake_case keys).
export interface StatusSnapshot {
  context_length: number | null;
  accumulated_cost: string | null;
  openrouter_remaining: number | null;
  session_cost: string | null;
  monthly_prompt_tokens: number;
  monthly_completion_tokens: number;
  monthly_request_count: number;
  monthly_cost: string | null;
  lsp_summary: string;
  model_capability: string;
  agent_mode: boolean;
}

export type NetworkPermission = "ask" | "allow" | "deny";

/**
 * Which capabilities a confined shell keeps — the value behind the 🛡 menu.
 * Defaults reproduce the pre-menu policy exactly, so an untouched project
 * changes nothing.
 */
export interface SandboxPermissions {
  /** `ask` = deny until the once-per-session egress prompt is answered. */
  network: NetworkPermission;
  project_write: boolean;
  temp_write: boolean;
  cache_write: boolean;
  credential_read: boolean;
  git_metadata_write: boolean;
}

export const DEFAULT_SANDBOX_PERMISSIONS: SandboxPermissions = {
  network: "ask",
  project_write: true,
  temp_write: true,
  cache_write: true,
  credential_read: false,
  git_metadata_write: false,
};

// Result of sandbox_state: the chip's initial paint, for a project seeded
// confined (sandbox = true) with no change event to announce it.
export interface SandboxState {
  enabled: boolean;
  // Host has a sandbox backend at all (sandbox-exec/bwrap). Constant per
  // host; needed because `effective` is false both when unsupported and when
  // merely switched off.
  available: boolean;
  effective: boolean;
  permissions: SandboxPermissions;
}

// Full appearance/UI DTO, returned in full by
// BOTH get_appearance and get_ui_settings. theme.ts and settings.ts each used
// to hand-type only the subset they read (2 fields / 7 fields); this is the
// canonical 9-field shape the bridge drift check verifies against the struct.
export interface AppearanceDto {
  ui_theme: string | null;
  ui_colors: Record<string, string>;
  ui_scale_percent: number | null;
  ui_font: string | null;
  terminal_font: string | null;
  ui_font_size: number | null;
  terminal_font_size: number | null;
  show_thinking: boolean | null;
  copy_on_select: boolean | null;
}

export interface BudgetSettingsDto {
  daily_tokens: number | null;
  daily_cents: number | null;
  monthly_cents: number | null;
}

export interface ParallelSettings {
  subagents: number;
  subagents_source: string;
  goals: number;
  goals_source: string;
  tools: number;
  tools_source: string;
}

/** One session in a peer group, as `peer/wire.shiba` sends it. */
export interface PeerStatus {
  name: string;
  host: string;
  branch: string;
  head: string;
  origin: string;
  note: string;
  claims: string[];
  link: number;
  features: string[];
  busy: boolean;
  /** Its link dropped; the coordinator keeps its work for a while. */
  away: boolean;
}

export interface PeerTask {
  n: number;
  from: string;
  text: string;
  /** Accepted, and not reported yet. */
  running: boolean;
}

/** A task this session sent, as the Peers dialog lists it. */
export interface PeerSent {
  n: number;
  to: string;
  text: string;
  state: string;
  result: string;
  /** Still open on the other side. */
  open: boolean;
}

export interface PeerState {
  name: string | null;
  /** Other sessions on this computer can find it. */
  visible: boolean;
  /** Open to the local network. */
  listening: boolean;
  /** A pairing code is still good. */
  pairing: boolean;
  /** The session this one is connected to. */
  coordinator: string | null;
  /** The session whose dropped link is dialled again. */
  reconnecting: string | null;
  auto: boolean;
  /** This session first; empty while no link is up. */
  sessions: PeerStatus[];
  tasks: PeerTask[];
  /** Oldest first; the dialog shows them newest first. */
  sent: PeerSent[];
}

export interface PeerNearby {
  name: string;
  cwd: string;
}

/** Sparse per-project timeout overrides. The host omits each key entirely
 *  when unset, so every field is optional here rather than nullable; keys
 *  are camelCase. */
export interface TimeLimitSettingsDto {
  bash?: string;
  check?: string;
  test?: string;
  runCode?: string;
  runRecipe?: string;
  terminal?: string;
  toolCall?: string;
  subagentBudget?: string;
  mcp?: string;
  hooks?: string;
  webFetch?: string;
  tavily?: string;
  searxng?: string;
  remoteSearch?: string;
  openrouter?: string;
  doctor?: string;
  gitProbe?: string;
  mcpInit?: string;
  lspInit?: string;
  approval?: string;
  lspRequestTimeoutSecs?: string;
  maxRoundTripsPerTurn?: string;
  maxToolCallsPerTurn?: string;
  goalMaxIter?: string;
  /** Which layer each field above came from, keyed by that field's camelCase
   *  name (`{ runCode: "this project" }`). Read-only: the apply path ignores
   *  it. */
  sources?: Record<string, string>;
}

export interface ProxyDto { upstream: string; var: string; inject: string; }
/** One row of the secrets modal Never carries
 *  the credential value itself. */
export interface SecretDto {
  name: string;
  plaintext: boolean;
  granted: boolean;
  program: string | null;
  hosts: string[];
  mode: "ask" | "session" | "always";
  mcp_servers: string[];
  proxy: ProxyDto | null;
}

/** From browser_open_url / browser_reload_page / browser_page_info. */
export interface PageInfo { url: string; title: string; }

/** From browser_resize_viewport, and the `browser-viewport-changed` event the
 *  `browser` tool's own resize emits. `overridden` is false when the size is
 *  the pane's own again, which is what the badge's reset button clears to. */
export interface ViewportInfo { width: number; height: number; overridden: boolean; }

/** What the user lets the agent do in a browser pane. Scripting defaults off;
 *  turning it on is the authorization, and it is pinned to the origin the
 *  pane was on at the time. */
export interface BrowserPermissions {
  navigate: boolean;
  read: boolean;
  capture: boolean;
  script: boolean;
}

/** The toolbar's view: what the user set, plus whether a scripting grant still
 *  applies where the page has ended up. `script && !scriptInScope` is the
 *  "suspended" state — the switch is on, the page has moved off the origin it
 *  was turned on for. */
export interface PermissionsView {
  permissions: BrowserPermissions;
  scriptInScope: boolean;
}

/** `browser-permissions-changed`: a PermissionsView tagged with its pane. */
export interface PermissionsEvent extends PermissionsView {
  paneId: string;
}

/** `browser-viewport-changed`: a ViewportInfo tagged with the pane it happened
 *  in, since one pane is mounted per tab that has the browser open. */
export interface ViewportEvent extends ViewportInfo { paneId: string; }

/** `browser-closed`: the pane the backend tore down. */
export interface PaneEvent { paneId: string; }
/** The agent is waiting on switch `key`; `null` once it stops waiting. */
export interface PermissionRequestEvent { paneId: string; key: keyof BrowserPermissions | null; }

/** `browser-open-requested`: the `browser` tool asking for a pane in whichever
 *  tab is showing this session. */
export interface BrowserOpenRequest { sessionId: string; }

/** One row from list_goals (snake_case). `stage` arrives as a display
 *  string; `driver` is one of these three literals. */
export interface LiveGoal {
  branch: string;
  text: string;
  stage: string;
  worktree_path: string | null;
  driver: "tui" | "gui" | "run_goal" | "remote";
  session_id: string | null;
  started_at_ms: number;
  base_errors: number | null;
}

/** One queued memory proposal. `index` is 1-based, the
 *  numbering `/memory` and `dismiss_memory_proposal` both use. */
export interface MemoryProposalDto {
  index: number;
  observation: string;
  source: string;
  session_id: string | null;
  at: number | null;
}

/** One recorded note. `bug` entries live in BUGS.md as a link to
 *  `docs/bugs-<slug>.md`; `decision` entries are inline in DECISIONS.md. */
export interface NoteDto {
  kind: string;
  title: string;
  detail_path: string | null;
  body: string | null;
}

/** One installed pack (`<config>/packs/<name>`) and what it contributes. */
export interface PackDto {
  name: string;
  dir: string;
  origin: string | null;
  summary: string;
  skills: string[];
  commands: string[];
  recipes: string[];
  declares_hooks: boolean;
}

/** One discovered `SKILL.md` bundle. */
export interface SkillDto {
  name: string;
  description: string;
  body: string;
}

/** Per-tool approval display rules, resolved in core.
 *
 *  QUA-6: this is the ONLY classification of approval-worthy tools. The GUI
 *  renders what the host decided — it does not test `tool_name` itself, because a
 *  second list in TypeScript is how the two front-ends drift apart. */
export interface ApprovalMeta {
  /** Show the destructive chip: this call writes, or its command matches a destructive needle. */
  destructive: boolean;
  /** Argument field the user may amend before approving; null when not editable. */
  editable_field: string | null;
  /** Argument field to render as prose under its own heading (a plan's markdown). */
  prose_field: string | null;
  /** Argument fields the diff preview already shows; suppressed from the table. */
  hidden_fields: string[];
  /** The modal may offer per-hunk approval of the previewed diff. */
  hunk_selectable: boolean;
}

/** One file a pending tool call would change, from `approval_preview`.
 *  `summary` is always safe to show alone; `diff` may be empty (binary,
 *  oversized, nothing to show) and `applied` is false when the diff could not
 *  be resolved against the file on disk. */
export interface ApprovalPreview {
  path: string;
  kind: string;
  summary: string;
  diff: string;
  added: number;
  removed: number;
  applied: boolean;
  truncated: boolean;
  /** The change split into hunks; empty when this call cannot be
   *  approved per hunk. Hunk selection is offered only if EVERY preview has some. */
  hunks: PreviewHunk[];
}

/** One hunk of a previewed change. */
export interface PreviewHunk {
  header: string;
  /** Unified-diff text of this hunk, `@@` header line included. */
  diff: string;
  added: number;
  removed: number;
}

/** One row from goal_details: a `LiveGoal` joined with its durable
 *  `.goal-state` run state. `detail_source` says which half answered — a
 *  `registry-only` row has no reachable sidecar (a `run_goal` run has no
 *  session id), so every state-derived field below it is at its default. */
export interface GoalDetailDto {
  branch: string;
  text: string;
  stage: string;
  driver: string;
  session_id: string | null;
  started_at_ms: number;
  worktree_path: string | null;
  base_errors: number | null;
  detail_source: "run-state" | "registry-only";
  stage_detail: string | null;
  iteration: number | null;
  iteration_max: number | null;
  verify_iters: number;
  review_iters: number;
  max_iter: number;
  plan_path: string | null;
  base_commit: string | null;
  task_branches: string[];
  acceptance_failures: number;
  acceptance_report: string | null;
  acceptance_base: "not-run" | "passed" | "failed";
  acceptance_base_output: string | null;
  acceptance_inherited: string | null;
  collapsed: boolean;
  task_mode: boolean;
  autonomous: boolean;
  driver_notices: string[];
  terminal_summary: string | null;
}

/** One finished `run_goal`, from the append-only `goal_runs.jsonl`. */
export interface GoalRunLogEntry {
  goal: string;
  outcome: string;
  findings_total: number;
  review_iters: number;
  prompt_tokens: number;
  completion_tokens: number;
  wall_ms: number;
  stage_timed_out: string | null;
}

export interface CostSummaryRow {
  year_month: string | null;
  server_url: string;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  cached_prompt_tokens: number;
  cost_cents: number;
  cost_label: string;
  /** Session files with spend in this row's bucket; set only on a period's
   *  total row. These are the paths `deleteSessions` takes. */
  session_paths: string[];
}
// This session's provider-cache collapses. Every field, `line` included, is
// computed by core so the panel and `/cost` show
// the same numbers and the same sentence — never recompute it here.
export interface CollapseSummary {
  episodes: number;
  tokens: number;
  round_trips: number;
  // Share of this session's cache-miss tokens, 0-100; null when nothing missed.
  miss_share_pct: number | null;
  line: string;
}

// One subagent's spend inside a session, as the expanded session row lists
// it. Same columns as a session's own row, plus which subagent it was — the
// run id the transcript labels it with.
export interface SubagentCostRow {
  subagent_id: number;
  server_url: string;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  cached_prompt_tokens: number;
  cost_cents: number;
  cost_label: string;
}

// One session in the Session range: which project it ran in, when it started,
// the prompt that began it, its own (provider, model) rows, and one row per
// subagent it spawned. The token and cost totals cover the session's own rows
// *and* its subagents' — what the session cost — while the expanded rows break
// the two apart.
export interface SessionCostGroup {
  session_id: string;
  /** The session file; empty when it is gone, so the row cannot be selected
   *  for deletion. */
  session_path: string;
  /** Last path component of `cwd`, for the row's label. */
  project: string;
  /** Full path, for the label's tooltip; empty when the session file is gone. */
  cwd: string;
  /** First usage row's timestamp; empty for a session with no rows yet. */
  started_at: string;
  /** The session file's start time; 0 when there is no sidecar. */
  started_unix: number;
  is_current: boolean;
  initial_prompt: string | null;
  /** The provider the session's **first turn** ran on; empty for a session
   *  with no rows yet. A session runs on many routes, so this is the one
   *  thing its own Provider cell can name. */
  first_turn_server_url: string;
  /** The model that first turn ran on; empty likewise. */
  first_turn_model: string;
  rows: CostSummaryRow[];
  subagents: SubagentCostRow[];
  total_cost_cents: number;
  prompt_tokens: number;
  completion_tokens: number;
  cached_prompt_tokens: number;
}

export interface CostSummaryResponse { rows: CostSummaryRow[]; total_cost_cents: number; sessions: SessionCostGroup[]; collapse?: CollapseSummary | null; has_older?: boolean; }

/** list_system_fonts returns untyped JSON on the host side (so the
 *  compiler enforces nothing about its shape); this is the object the command
 *  actually constructs. */
export interface SystemFontsDto { font_families: string[]; monospace_fonts: string[]; }

export interface TurnInfo {
  index: number;
  prompt: string;
  elapsed_ms: number;
  tool_call_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  prompt_cache_hit_tokens: number | null;
  reasoning_tokens: number | null;
  started_at: string;
  llm_wait_ms: number;
  tool_exec_ms: number;
  subagent_wait_ms: number;
  subagent_prompt_tokens: number;
  subagent_completion_tokens: number;
  approval_wait_ms: number;
  round_trip_count: number;
  stale_bytes_reclaimed: number;
  cross_turn_cache_hits: number;
  cross_turn_bytes_saved: number;
  compaction_count: number;
  compaction_tokens_saved: number;
  /** Prompt tokens the provider re-billed after dropping a prefix this client
   *  never moved — paid for nothing, and unpreventable locally. */
  provider_cache_collapse_tokens: number;
  /** Collapse runs behind those tokens (episodes, not requests). */
  provider_cache_collapses: number;
  retry_count: number;
  model: string;
  server_url: string;
  cost_cents: number | null;
  /** Thousandths-of-a-cent price, stored at record time. */
  cost_millicents: number | null;
  edit_tolerant_recoveries: number;
  json_repairs_applied: number;
  tool_timeouts: number;
  tool_errors: number;
  no_progress_round_trips: number;
  context_peak_tokens: number;
  turn_end_reason: string | null;
}
