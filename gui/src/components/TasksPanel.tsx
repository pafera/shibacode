import { useState } from "react";
import type { PlanState } from "../hooks/useAgentStream";
import { zoomVh } from "../lib/viewportUnits";
import { beginDockDrag, DockMenuButton } from "./DockControls";
import { consumeDockDragClick } from "../lib/dockDrag";
import { isSideEdge } from "../lib/dock";
import { useDockStore } from "../stores/dock";

interface StatusMeta {
  icon: string;
  color: string;
}

const STATUS_ICONS: Record<string, StatusMeta> = {
  done:        { icon: "✔", color: "var(--ui-status-favorite)" },
  in_progress: { icon: "→", color: "var(--ui-status-waiting)" },
  failed:      { icon: "✗", color: "var(--ui-status-error)" },
  blocked:     { icon: "·", color: "var(--ui-text-dim)" },
  pending:     { icon: " ", color: "var(--ui-text-dim)" },
};

function iconFor(status: string): StatusMeta {
  return STATUS_ICONS[status] ?? { icon: " ", color: "var(--ui-text-dim)" };
}

export function TasksPanel({ plans }: { plans: PlanState[] }) {
  const [collapsed, setCollapsed] = useState(true);
  // A side strip is tall: the dock divider sizes the panel, so the task list
  // uses the full box instead of the short row cap.
  const side = isSideEdge(useDockStore((s) => s.panels.tasks.edge));

  let total = 0;
  let done = 0;
  let inProgress = false;
  for (const plan of plans) {
    for (const task of plan.tasks) {
      total++;
      if (task.status === "done") done++;
      if (task.status === "in_progress") inProgress = true;
    }
  }

  if (total === 0) return null;

  const headerIcon = inProgress ? "→" : "✔";
  const headerColor = collapsed
    ? (inProgress ? "var(--ui-status-waiting)" : "var(--ui-text-dim)")
    : "var(--ui-text-primary)";

  return (
    <div
      style={{
        borderTop: "1px solid var(--chrome-border)",
        background: "var(--chrome-bg-deep)",
        cursor: "pointer",
        userSelect: "none",
        fontSize: 12,
        fontFamily: "var(--ui-mono)",
      }}
      onClick={() => {
        if (consumeDockDragClick()) return;
        setCollapsed(c => !c);
      }}
    >
      <div
        onMouseDown={(e) => beginDockDrag("tasks", e)}
        style={{
          padding: "4px 12px",
          display: "flex",
          alignItems: "center",
          gap: 6,
          color: headerColor,
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {collapsed
            ? `[${headerIcon}] ${done}/${total} tasks ▸`
            : `[${headerIcon}] ${done}/${total} tasks ▾`}
        </span>
        <span style={{ marginLeft: "auto", display: "inline-flex" }}>
          <DockMenuButton id="tasks" />
        </span>
      </div>

      {/* Capped height so a long plan scrolls in-panel instead of pushing the
          composer off-screen; the dock divider sizes the panel itself. */}
      {!collapsed && (
        <div
          data-testid="tasks-list"
          style={{
            padding: "6px 12px",
            maxHeight: side ? undefined : `min(${zoomVh(0.4)}, 320px)`,
            overflowY: "auto",
          }}
        >
          {plans.map(plan => (
            <div key={plan.plan_id}>
              {plans.length > 1 && (
                <div
                  style={{
                    color: "var(--ui-accent-primary)",
                    fontWeight: "bold",
                    marginBottom: 2,
                    marginTop: 4,
                  }}
                >
                  {plan.plan_id}
                </div>
              )}
              {plan.tasks.map(task => {
                const meta = iconFor(task.status);
                const descColor =
                  task.status === "done"
                    ? "var(--ui-text-dim)"
                    : "var(--ui-text-primary)";
                return (
                  <div
                    key={task.task_id}
                    style={{
                      display: "flex",
                      gap: 10,
                      padding: "2px 0",
                      alignItems: "flex-start",
                    }}
                  >
                    <span
                      style={{
                        color: meta.color,
                        flexShrink: 0,
                        width: 24,
                        textAlign: "center",
                        fontWeight: "bold",
                      }}
                    >
                      [{meta.icon}]
                    </span>
                    <span style={{ color: descColor }}>
                      {task.description || task.task_id}
                      {task.note && (
                        <span
                          style={{
                            color: "var(--ui-text-dim)",
                            fontStyle: "italic",
                          }}
                        >
                          {" — "}{task.note}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
