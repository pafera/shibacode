import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Context label shown in the fallback header and log line. */
  label?: string;
  /** Custom fallback; reset clears error state so the subtree re-mounts. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render throws in the subtree, shows an inline error card instead of
 * blanking the app. Class component: no hook equivalent for getDerivedStateFromError.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep diagnosable in devtools after the fallback card is dismissed.
    console.error(
      `ErrorBoundary${this.props.label ? ` [${this.props.label}]` : ""} caught:`,
      error,
      info.componentStack,
    );
  }

  reset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;

    if (this.props.fallback) return this.props.fallback(error, this.reset);

    return (
      <div
        role="alert"
        style={{
          fontFamily: "var(--ui-mono)",
          fontSize: 12,
          color: "var(--ui-status-error)",
          background: "var(--ui-danger-bg)",
          border: "1px solid var(--ui-status-error)",
          borderRadius: 4,
          padding: "10px 12px",
          margin: 12,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        }}
      >
        <div style={{ fontWeight: 600 }}>
          {this.props.label ? `${this.props.label} crashed` : "Something went wrong"}
        </div>
        <div>{error.message || String(error)}</div>
        <button
          type="button"
          onClick={this.reset}
          style={{
            alignSelf: "flex-start",
            fontFamily: "inherit",
            fontSize: 12,
            color: "var(--ui-status-error)",
            background: "transparent",
            border: "1px solid var(--ui-status-error)",
            borderRadius: 4,
            padding: "3px 10px",
            cursor: "pointer",
          }}
        >
          Try again
        </button>
      </div>
    );
  }
}
