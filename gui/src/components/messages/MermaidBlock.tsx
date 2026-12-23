import { memo, useCallback, useId, useState } from "react";

type RenderState =
  | { status: "idle" }
  | { status: "rendering" }
  | { status: "rendered"; svg: string }
  | { status: "error"; message: string };

/**
 * Renders a fenced ```mermaid block from assistant output.
 *
 * The source is untrusted — assistant text can be prompt-injected the same
 * way a markdown image or link can (see `AssistantMessage`'s `isRemote`
 * gates) — so nothing runs until the user clicks "Render diagram": no
 * parsing, no dynamic import, on mount. `mermaid` itself is dynamically
 * imported so its dependency tree (d3/cytoscape/dagre/katex) never lands in
 * the app's initial bundle.
 *
 * `securityLevel: "strict"` runs mermaid's own DOMPurify sanitization pass on
 * the SVG it produces before it is injected.
 */
export const MermaidBlock = memo(function MermaidBlock({ source }: { source: string }) {
  const [state, setState] = useState<RenderState>({ status: "idle" });
  const rawId = useId();
  const id = `mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const render = useCallback(async () => {
    setState({ status: "rendering" });
    try {
      const mermaid = (await import("mermaid")).default;
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
      const { svg } = await mermaid.render(id, source);
      setState({ status: "rendered", svg });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }, [id, source]);

  if (state.status === "rendered") {
    return (
      <div
        className="mermaid-diagram"
        style={{ margin: "8px 0" }}
        // mermaid's renderer produced this markup and sanitized it
        // (securityLevel: "strict" above) before this component ever sees it.
        dangerouslySetInnerHTML={{ __html: state.svg }}
      />
    );
  }

  return (
    <div style={{ margin: "8px 0" }}>
      <pre
        style={{
          margin: 0,
          padding: 8,
          background: "var(--chrome-bg-deep)",
          border: "1px solid var(--chrome-border)",
          borderRadius: 4,
          fontSize: 12,
          whiteSpace: "pre-wrap",
          userSelect: "text",
        }}
      >
        <code>{source}</code>
      </pre>
      <button
        type="button"
        onClick={() => void render()}
        disabled={state.status === "rendering"}
        style={{
          marginTop: 4,
          fontSize: 12,
          padding: "2px 8px",
          cursor: state.status === "rendering" ? "default" : "pointer",
        }}
      >
        {state.status === "rendering" ? "Rendering…" : "Render diagram"}
      </button>
      {state.status === "error" && (
        <div style={{ color: "var(--ui-status-error)", fontSize: 12, marginTop: 4 }}>
          diagram render failed: {state.message}
        </div>
      )}
    </div>
  );
});
