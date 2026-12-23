import React from "react";
import { Tooltip } from "./Tooltip";
import ActiveSessionStatus from "./ActiveSessionStatus";

interface ActiveSessionRowProps {
  tabId: string;
  projectName: string;
  topic: string;
  cwd: string;
  isActive: boolean;
  isHovered: boolean;
  onHover(): void;
  onLeave(): void;
  onActivate(): void;
  onClose(): void;
}

export default function ActiveSessionRow({
  tabId,
  projectName,
  topic,
  cwd,
  isActive,
  isHovered,
  onHover,
  onLeave,
  onActivate,
  onClose,
}: ActiveSessionRowProps) {
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onActivate();
    }
  };

  const handleCloseKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 5,
        padding: "5px 5px",
        borderRadius: 3,
        cursor: "pointer",
        background: isHovered ? "var(--ui-hover-bg)" : undefined,
      }}
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      onClick={onActivate}
      onKeyDown={handleKeyDown}
      aria-label={`Activate: ${topic} — ${projectName}`}
      aria-current={isActive ? "true" : undefined}
    >
      <span
        style={{
          color: "var(--ui-accent-primary)",
          fontSize: 14,
        }}
        aria-label="Status: active"
      >
        ●
      </span>

      <div style={{ flex: 1, minWidth: 0 }}>
        <Tooltip content={topic} style={{ display: "block" }}>
        <span
          style={{
            fontSize: 12,
            color: isHovered ? "var(--ui-hover-text)" : "var(--ui-text-primary)",
            display: "block",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {topic}
        </span>
        </Tooltip>
        {/* The project name is no longer a row subtitle: the sidebar groups
            sessions under one header per project, so repeating it here is
            noise. It stays in the aria-label, which is what a screen reader
            needs to tell two same-topic sessions apart. */}
        <ActiveSessionStatus tabId={tabId} />
      </div>

      <span
        role="button"
        tabIndex={isHovered ? 0 : -1}
        aria-hidden={!isHovered}
        aria-label="Close session"
        style={{
          fontSize: 22,
          lineHeight: 1,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "4px 8px",
          minWidth: 28,
          minHeight: 28,
          flexShrink: 0,
          cursor: "pointer",
          color: isHovered ? "var(--ui-hover-text)" : "var(--ui-text-dim)",
          opacity: isHovered ? 1 : 0,
          pointerEvents: isHovered ? "auto" : "none",
        }}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        onKeyDown={handleCloseKeyDown}
      >
        ×
      </span>
    </div>
  );
}
