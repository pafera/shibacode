import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor, screen, within } from "@testing-library/react";
import { ProviderPanel } from "./ProviderPanel";
import type { ModelEndpointDto } from "../types";

// The options dialog is the last step of a switch for chat/fallback/secondary
// scopes; stub it so these tests cover the picker's own wiring (which scope
// opens it, and that the picker no longer closes behind it) rather than
// re-testing the dialog.
const optionsDialog = vi.hoisted(() => ({ onClose: null as null | (() => void) }));
vi.mock("./ModelOptionsDialog", () => ({
  ModelOptionsDialog: (props: { onClose: () => void }) => {
    optionsDialog.onClose = props.onClose;
    return <div data-testid="model-options-dialog" />;
  },
}));

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "get_provider_settings")
      return Promise.resolve({ server_url: "http://localhost:8080", model: "m0", source: "project" });
    if (cmd === "list_models")
      return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
    if (cmd === "apply_provider")
      return Promise.resolve({ text: "switched to model-a @ http://localhost:8080", level: "success" });
    return Promise.resolve(undefined);
  });
});

describe("ProviderPanel", () => {
  it("loads models for the seeded provider and applies the picked one", async () => {
    const onApplied = vi.fn();
    const onClose = vi.fn();
    const { findByText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={onApplied} onClose={onClose} />
    );

    const row = await findByText("model-a");
    fireEvent.click(row);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "apply_provider",
        expect.objectContaining({
          sessionId: "s1",
          cwd: "/p",
          serverUrl: "http://localhost:8080",
          model: "model-a",
        })
      )
    );
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    // The options dialog takes over the close for chat scope.
    await screen.findByTestId("model-options-dialog");
    expect(onClose).not.toHaveBeenCalled();
    optionsDialog.onClose!();
    expect(onClose).toHaveBeenCalled();
  });

  it("surfaces the published name/canonical_id and filters by them", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_provider_settings")
        return Promise.resolve({ server_url: "https://opencode.ai/inference/go/openai/v1", model: "m0", source: "project" });
      if (cmd === "list_models")
        return Promise.resolve([
          { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash 1214", canonical_id: "deepseek/deepseek-v4.1-flash-1214", context_length: 1000000, prompt_price: null, completion_price: null },
          { id: "deepseek-v4-pro", name: null, canonical_id: null, context_length: 1000000, prompt_price: null, completion_price: null },
        ]);
      if (cmd === "apply_provider")
        return Promise.resolve({ text: "switched", level: "success" });
      return Promise.resolve(undefined);
    });
    const { findByText, findByPlaceholderText, queryByText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    const label = "deepseek-v4.1-flash — DeepSeek V4.1 Flash 1214 [deepseek/deepseek-v4.1-flash-1214]";
    const row = await findByText(label);
    const search = await findByPlaceholderText("search models…");
    fireEvent.change(search, { target: { value: "1214" } });
    await waitFor(() => expect(queryByText("deepseek-v4-pro")).toBeNull());
    expect(await findByText(label)).toBeTruthy();
    fireEvent.click(row);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "apply_provider",
        expect.objectContaining({ model: "deepseek-v4.1-flash" })
      )
    );
  });

  it("closes the modal when clicking the same model as current", async () => {
    const onApplied = vi.fn();
    const onClose = vi.fn();
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_provider_settings")
        return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
      if (cmd === "list_providers")
        return Promise.resolve([{ name: "Local", url: "http://localhost:8080" }]);
      if (cmd === "list_models")
        return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
      if (cmd === "apply_provider")
        return Promise.resolve({ text: "saved model-a @ http://localhost:8080 — applies on next message", level: "info" });
      return Promise.resolve(undefined);
    });
    const { findByTestId } = render(
      <ProviderPanel sessionId={null} cwd="/p" onApplied={onApplied} onClose={onClose} />
    );
    // findByTestId: findByText ambiguously matches the "current model" label too.
    const row = await findByTestId("model-row-model-a");
    fireEvent.click(row);
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    await screen.findByTestId("model-options-dialog");
    expect(onClose).not.toHaveBeenCalled();
    optionsDialog.onClose!();
    expect(onClose).toHaveBeenCalled();
  });

  it("closes the modal when pressing the manual Apply button", async () => {
    const onClose = vi.fn();
    const onApplied = vi.fn();
    const { findByPlaceholderText, findByText } = render(
      <ProviderPanel sessionId={null} cwd="/p" onApplied={onApplied} onClose={onClose} />
    );
    const input = await findByPlaceholderText("or type a model id…");
    fireEvent.change(input, { target: { value: "model-a" } });
    const btn = await findByText("Apply");
    fireEvent.click(btn);
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    await screen.findByTestId("model-options-dialog");
    expect(onClose).not.toHaveBeenCalled();
    optionsDialog.onClose!();
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the API-key field when the model list returns auth-required", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_provider_settings")
        return Promise.resolve({ server_url: "https://openrouter.ai/api/v1", model: "", source: "default" });
      if (cmd === "list_models") return Promise.reject("auth-required");
      return Promise.resolve(undefined);
    });
    const { findByPlaceholderText } = render(
      <ProviderPanel sessionId={null} cwd="/p" onApplied={() => {}} onClose={() => {}} />
    );
    expect(await findByPlaceholderText("sk-…")).toBeTruthy();
  });

  describe("scope=subagent", () => {
    it("calls get_subagent_settings on mount", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_subagent_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_subagent_provider")
          return Promise.resolve({ text: "switched to model-a for subagent", level: "success" });
        return Promise.resolve(undefined);
      });
      render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="subagent" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("get_subagent_settings", expect.anything()));
    });

    it("clicking a model row calls apply_subagent_provider", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_subagent_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_subagent_provider")
          return Promise.resolve({ text: "switched to model-a for subagent", level: "success" });
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="subagent" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      const row = await findByText("model-a");
      fireEvent.click(row);
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_subagent_provider",
          expect.objectContaining({
            sessionId: "s1",
            cwd: "/p",
            serverUrl: "http://localhost:8080",
            model: "model-a",
          })
        )
      );
    });

    it('shows "Subagent: using normal chat model" when model is empty', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_subagent_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="subagent" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText(/using normal chat model/)).toBeTruthy();
    });

    it('shows "Subagent: {model}" when model is set', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_subagent_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText, queryByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="subagent" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      const subagentLine = await findByText(/^Subagent:/);
      expect(subagentLine.textContent).toContain("model-a");
      expect(queryByText("using normal chat model")).toBeNull();
    });

    it('says "Subagent provider & model" in the title', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_subagent_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="subagent" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText(/Subagent provider.*model/)).toBeTruthy();
    });
  });

  describe("scope=fallback", () => {
    it("calls get_fallback_settings on mount", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_fallback_provider")
          return Promise.resolve({ text: "switched to model-a for fallback", level: "success" });
        return Promise.resolve(undefined);
      });
      render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("get_fallback_settings", expect.anything()));
    });

    it("clicking a model row calls apply_fallback_provider", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_fallback_provider")
          return Promise.resolve({ text: "switched to model-a for fallback", level: "success" });
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      const row = await findByText("model-a");
      fireEvent.click(row);
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_fallback_provider",
          expect.objectContaining({
            sessionId: "s1",
            cwd: "/p",
            serverUrl: "http://localhost:8080",
            model: "model-a",
          })
        )
      );
    });

    it('shows "Fallback: not set (disabled)" when model is empty', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText(/not set \(disabled\)/)).toBeTruthy();
    });

    it('shows "Fallback: {model}" when model is set', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText, queryByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      const fallbackLine = await findByText(/^Fallback:/);
      expect(fallbackLine.textContent).toContain("model-a");
      expect(queryByText("not set (disabled)")).toBeNull();
    });

    it('says "Fallback provider & model" in the title', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText(/Fallback provider.*model/)).toBeTruthy();
    });

    it("renders provider search input for fallback scope", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_providers")
          return Promise.resolve([{ name: "Local", url: "http://localhost:8080" }]);
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByPlaceholderText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByPlaceholderText("search providers…")).toBeTruthy();
    });
  });

  describe("Default row on auxiliary scopes", () => {
    it("shows a pinned Default row for a non-chat scope and clears the pair on click", async () => {
      const onApplied = vi.fn();
      const onClose = vi.fn();
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_vision_proxy_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project" });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_vision_proxy_provider")
          return Promise.resolve({ text: "vision proxy reset to default", level: "success" });
        return Promise.resolve(undefined);
      });
      const { container } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="vision_proxy" onApplied={onApplied} onClose={onClose} />
      );
      // Wait for the mount calls to settle: `loading` toggling remounts the row,
      // so the node captured while loading is detached by the time it is clicked.
      await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("get_vision_proxy_settings", expect.anything()));
      await waitFor(() => expect(within(container).getByTestId("model-row-default")).toBeTruthy());
      const row = within(container).getByTestId("model-row-default");
      expect(row.textContent).toContain("Default — images go to the main model");
      fireEvent.click(row);
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_vision_proxy_provider",
          expect.objectContaining({ sessionId: "s1", cwd: "/p", serverUrl: "", model: "" })
        )
      );
      await waitFor(() => expect(onApplied).toHaveBeenCalled());
      await waitFor(() => expect(onClose).toHaveBeenCalled());
    });

    it("Ctrl+D clears the scope from anywhere in the dialog", async () => {
      const onApplied = vi.fn();
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project" });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_fallback_provider")
          return Promise.resolve({ text: "fallback reset to default", level: "success" });
        return Promise.resolve(undefined);
      });
      render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="fallback" onApplied={onApplied} onClose={vi.fn()} />
      );
      await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("get_fallback_settings", expect.anything()));
      fireEvent.keyDown(window, { key: "d", ctrlKey: true });
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_fallback_provider",
          expect.objectContaining({ sessionId: "s1", cwd: "/p", serverUrl: "", model: "" })
        )
      );
    });

    it("does not show a Default row for the chat scope", async () => {
      const { container } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      await within(container).findByText("model-a");
      expect(within(container).queryByTestId("model-row-default")).toBeNull();
    });
  });

  describe("scope=compact", () => {
    it("calls get_compact_settings on mount and shows the loaded threshold and prune floor", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_compact_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7, autocompact_threshold: 70, prune_floor_tokens: 48000 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_compact_provider")
          return Promise.resolve({ text: "switched to model-a for compaction", level: "success" });
        return Promise.resolve(undefined);
      });
      const { findByLabelText, findByPlaceholderText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="compact" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("get_compact_settings", expect.anything()));
      const slider = await findByLabelText("Auto-compact percentage");
      expect((slider as HTMLInputElement).value).toBe("70");
      const pruneInput = await findByPlaceholderText("48000, 48k, or off — blank = built-in default");
      expect(pruneInput).toHaveValue("48000");
    });

    it("names the layer each prefilled compaction value came from", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_compact_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", autocompact_threshold: 70, prune_floor_tokens: 48000, autocompact_source: "global", prune_floor_source: "built-in default" });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="compact" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText("(global)")).toBeTruthy();
      expect(await findByText("48000 tokens (built-in default)")).toBeTruthy();
    });

    it("clicking a model row calls apply_compact_provider with the full payload", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_compact_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7, autocompact_threshold: 70, prune_floor_tokens: 48000 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_compact_provider")
          return Promise.resolve({ text: "switched to model-a for compaction", level: "success" });
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="compact" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      const row = await findByText("model-a");
      fireEvent.click(row);
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_compact_provider",
          expect.objectContaining({
            sessionId: "s1",
            cwd: "/p",
            serverUrl: "http://localhost:8080",
            model: "model-a",
            autocompactThreshold: 70,
            pruneFloor: "48000",
          })
        )
      );
    });

    it("maps a slider value of 0 to autocompactThreshold null in the payload", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_compact_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7, autocompact_threshold: 70, prune_floor_tokens: 48000 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_compact_provider")
          return Promise.resolve({ text: "switched to model-a for compaction", level: "success" });
        return Promise.resolve(undefined);
      });
      const { findByLabelText, findByPlaceholderText, findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="compact" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      const slider = await findByLabelText("Auto-compact percentage");
      fireEvent.change(slider, { target: { value: "0" } });
      expect(slider).toHaveValue("0");
      const input = await findByPlaceholderText("or type a model id…");
      fireEvent.change(input, { target: { value: "model-a" } });
      const applyBtn = await findByText("Apply");
      fireEvent.click(applyBtn);
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_compact_provider",
          expect.objectContaining({
            model: "model-a",
            autocompactThreshold: null,
            pruneFloor: "48000",
          })
        )
      );
    });

    it("renders no reasoning or temperature controls (they moved to the model-options dialog)", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_compact_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7, autocompact_threshold: 70, prune_floor_tokens: 48000 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByLabelText, queryByLabelText, queryByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="compact" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      await findByLabelText("Auto-compact percentage");
      expect(queryByLabelText("Temperature")).toBeNull();
      expect(queryByText("Reasoning effort")).toBeNull();
    });
  });

  describe("scope=secondary_fallback", () => {
    it('says "Secondary fallback provider & model" in the title', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_secondary_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="secondary_fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText(/Secondary fallback provider.*model/)).toBeTruthy();
    });

    it('shows "Secondary fallback: not set (disabled)" when model is empty', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_secondary_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="secondary_fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText(/not set \(disabled\)/)).toBeTruthy();
    });

    it('shows "Secondary fallback: {model}" when model is set', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_secondary_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByText, queryByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="secondary_fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      const fallbackLine = await findByText(/^Secondary fallback:/);
      expect(fallbackLine.textContent).toContain("model-a");
      expect(queryByText("not set (disabled)")).toBeNull();
    });

    it("clicking a model row calls apply_secondary_fallback_provider", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_secondary_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_secondary_fallback_provider")
          return Promise.resolve({ text: "switched to model-a for secondary fallback", level: "success" });
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="secondary_fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      const row = await findByText("model-a");
      fireEvent.click(row);
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_secondary_fallback_provider",
          expect.objectContaining({
            sessionId: "s1",
            cwd: "/p",
            serverUrl: "http://localhost:8080",
            model: "model-a",
          })
        )
      );
    });

    it("closes the modal when pressing the manual Apply button", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_secondary_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_secondary_fallback_provider")
          return Promise.resolve({ text: "ok", level: "success" });
        return Promise.resolve(undefined);
      });
      const onClose = vi.fn();
      const onApplied = vi.fn();
      const { findByPlaceholderText, findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="secondary_fallback" onApplied={onApplied} onClose={onClose} />
      );
      const input = await findByPlaceholderText("or type a model id…");
      fireEvent.change(input, { target: { value: "model-a" } });
      const applyBtn = await findByText("Apply");
      fireEvent.click(applyBtn);
      await waitFor(() => expect(onApplied).toHaveBeenCalled());
      await screen.findByTestId("model-options-dialog");
      expect(onClose).not.toHaveBeenCalled();
      optionsDialog.onClose!();
      expect(onClose).toHaveBeenCalled();
    });

    it("renders provider search input for secondary_fallback scope", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_secondary_fallback_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "", source: "default", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_providers")
          return Promise.resolve([{ name: "Local", url: "http://localhost:8080" }]);
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        return Promise.resolve(undefined);
      });
      const { findByPlaceholderText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="secondary_fallback" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByPlaceholderText("search providers…")).toBeTruthy();
    });
  });

  describe("recent models sidebar", () => {
    it("lists recent pairs from list_recent_model_pairs", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_providers")
          return Promise.resolve([{ name: "Local", url: "http://localhost:8080" }]);
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "list_recent_model_pairs")
          return Promise.resolve([
            { url: "https://openrouter.ai/api/v1", model: "recent-model-1" },
            { url: "http://localhost:8080", model: "recent-model-2" },
          ]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText("recent-model-1")).toBeTruthy();
      expect(await findByText("recent-model-2")).toBeTruthy();
    });

    it("clicking a recent pair applies it with its own provider URL", async () => {
      const onApplied = vi.fn();
      const onClose = vi.fn();
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_providers")
          return Promise.resolve([{ name: "Local", url: "http://localhost:8080" }]);
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "list_recent_model_pairs")
          return Promise.resolve([{ url: "https://openrouter.ai/api/v1", model: "recent-model-1" }]);
        if (cmd === "apply_provider")
          return Promise.resolve({ text: "switched to recent-model-1 @ https://openrouter.ai/api/v1", level: "success" });
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={onApplied} onClose={onClose} />
      );
      const entry = await findByText("recent-model-1");
      fireEvent.click(entry);
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_provider",
          expect.objectContaining({
            sessionId: "s1",
            cwd: "/p",
            serverUrl: "https://openrouter.ai/api/v1",
            model: "recent-model-1",
          })
        )
      );
      await waitFor(() => expect(onApplied).toHaveBeenCalled());
      await screen.findByTestId("model-options-dialog");
      expect(onClose).not.toHaveBeenCalled();
      optionsDialog.onClose!();
      expect(onClose).toHaveBeenCalled();
    });

    it('shows "no recent models" when the list is empty', async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "model-a", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "list_recent_model_pairs") return Promise.resolve([]);
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText("no recent models")).toBeTruthy();
    });
  });

  describe("DeepSeek peak-hour warning", () => {
    // Seeded provider is DeepSeek's own API; `deepseek_peak_status` says peak.
    it("shows the warning when DeepSeek is selected during peak hours", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "https://api.deepseek.com/v1", model: "deepseek-v4-flash", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_providers")
          return Promise.resolve([{ name: "Deepseek", url: "https://api.deepseek.com/v1" }]);
        if (cmd === "list_models")
          return Promise.resolve([{ id: "deepseek-v4-flash", context_length: 1000000, prompt_price: null, completion_price: null }]);
        if (cmd === "deepseek_peak_status")
          return Promise.resolve({ is_deepseek: true, peak: true, approaching: false, minutes_until_peak: null, utc_hour: 7, utc_minute: 420 });
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText(/DeepSeek peak-hour pricing is active/)).toBeTruthy();
      expect(await findByText(/7:00 UTC/)).toBeTruthy();
    });

    it("shows the warning when DeepSeek is selected within 30 minutes before peak", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "https://api.deepseek.com/v1", model: "deepseek-v4-flash", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "deepseek-v4-flash", context_length: 1000000, prompt_price: null, completion_price: null }]);
        if (cmd === "deepseek_peak_status")
          return Promise.resolve({ is_deepseek: true, peak: false, approaching: true, minutes_until_peak: 12, utc_hour: 5, utc_minute: 348 });
        return Promise.resolve(undefined);
      });
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      expect(await findByText(/DeepSeek peak-hour pricing starts in 12 min/)).toBeTruthy();
    });

    it("hides the warning for DeepSeek during off-peak hours", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "https://api.deepseek.com/v1", model: "deepseek-v4-flash", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "deepseek-v4-flash", context_length: 1000000, prompt_price: null, completion_price: null }]);
        if (cmd === "deepseek_peak_status")
          return Promise.resolve({ is_deepseek: true, peak: false, approaching: false, minutes_until_peak: null, utc_hour: 12, utc_minute: 720 });
        return Promise.resolve(undefined);
      });
      const { queryByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith("deepseek_peak_status", expect.objectContaining({ serverUrl: "https://api.deepseek.com/v1" }))
      );
      expect(queryByText(/DeepSeek peak-hour pricing/)).toBeNull();
    });

    it("hides the warning for a non-DeepSeek provider even at peak", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "https://openrouter.ai/api/v1", model: "m", source: "project", reasoning: null, temperature: null, effective_temperature: 0.7 });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "m", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "deepseek_peak_status")
          return Promise.resolve({ is_deepseek: false, peak: false, approaching: false, minutes_until_peak: null, utc_hour: 7, utc_minute: 420 });
        return Promise.resolve(undefined);
      });
      const { queryByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
      );
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith("deepseek_peak_status", expect.objectContaining({ serverUrl: "https://openrouter.ai/api/v1" }))
      );
      expect(queryByText(/DeepSeek peak-hour pricing/)).toBeNull();
    });
  });
  describe("subagent follow-up offer", () => {
    /** Base mock plus a subagent scope pointed at `subModel`. */
    function mockWithSubagent(subModel: string, subUrl = "http://localhost:8080") {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "m0", source: "project" });
        if (cmd === "get_subagent_settings")
          return Promise.resolve({ server_url: subUrl, model: subModel, source: "project" });
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_provider")
          return Promise.resolve({ text: "switched to model-a", level: "success" });
        if (cmd === "apply_subagent_provider")
          return Promise.resolve({ text: "subagent model set to model-a", level: "success" });
        return Promise.resolve(undefined);
      });
    }

    it("offers to move the subagent model too, and does so on accept", async () => {
      mockWithSubagent("some-other-model");
      const onClose = vi.fn();
      const { findByText, getByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={onClose} />
      );
      fireEvent.click(await findByText("model-a"));

      // The panel stays open on the offer rather than closing behind it.
      await findByText("Switch the subagent model too?");
      expect(onClose).not.toHaveBeenCalled();

      fireEvent.click(getByText("Switch both"));
      await waitFor(() =>
        expect(invokeMock).toHaveBeenCalledWith(
          "apply_subagent_provider",
          expect.objectContaining({ model: "model-a" }),
        )
      );
      // The offer closes into the options dialog, not straight to the picker's close.
      await screen.findByTestId("model-options-dialog");
      expect(onClose).not.toHaveBeenCalled();
      optionsDialog.onClose!();
      expect(onClose).toHaveBeenCalled();
    });

    it("declining closes without touching the subagent scope", async () => {
      mockWithSubagent("some-other-model");
      const onClose = vi.fn();
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={onClose} />
      );
      fireEvent.click(await findByText("model-a"));
      fireEvent.click(await findByText("Keep some-other-model"));
      await screen.findByTestId("model-options-dialog");
      expect(onClose).not.toHaveBeenCalled();
      optionsDialog.onClose!();
      expect(onClose).toHaveBeenCalled();
      expect(invokeMock).not.toHaveBeenCalledWith("apply_subagent_provider", expect.anything());
    });

    // A no-op change would train the user to dismiss the dialog without reading it.
    it("stays silent when the subagent is already on the picked model", async () => {
      mockWithSubagent("model-a");
      const onClose = vi.fn();
      const { findByText, queryByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={onClose} />
      );
      fireEvent.click(await findByText("model-a"));
      await screen.findByTestId("model-options-dialog");
      expect(queryByText("Switch the subagent model too?")).toBeNull();
      optionsDialog.onClose!();
      expect(onClose).toHaveBeenCalled();
    });

    // Other scopes are the explicit per-scope pickers; cross-applying from one would be circular.
    it("never offers from the subagent picker itself", async () => {
      mockWithSubagent("some-other-model");
      const onClose = vi.fn();
      const { findByText, queryByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" scope="subagent" onApplied={vi.fn()} onClose={onClose} />
      );
      fireEvent.click(await findByText("model-a"));
      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(queryByText("Switch the subagent model too?")).toBeNull();
    });

    // A failed follow-up read must not strand the panel; the chat model already switched.
    it("closes normally when the subagent settings cannot be read", async () => {
      invokeMock.mockImplementation((cmd: string) => {
        if (cmd === "get_provider_settings")
          return Promise.resolve({ server_url: "http://localhost:8080", model: "m0", source: "project" });
        if (cmd === "get_subagent_settings") return Promise.reject("db error");
        if (cmd === "list_models")
          return Promise.resolve([{ id: "model-a", context_length: 4096, prompt_price: null, completion_price: null }]);
        if (cmd === "apply_provider")
          return Promise.resolve({ text: "switched", level: "success" });
        return Promise.resolve(undefined);
      });
      const onClose = vi.fn();
      const { findByText } = render(
        <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={onClose} />
      );
      fireEvent.click(await findByText("model-a"));
      await screen.findByTestId("model-options-dialog");
      optionsDialog.onClose!();
      expect(onClose).toHaveBeenCalled();
    });
  });
});

// --- the model tree: models, expandable to their source providers ---------
//
// A gateway model id is not one backend. These cover the state the second
// level encodes, which is not the same as the rows it renders: "unrestricted"
// and "everything checked" are one state, and the difference is why the
// toggle has to materialise the list before removing from it.

const ENDPOINTS = [
  { provider_name: "Z.AI", context_length: 1048576, prompt_price: "0.000000075",
    completion_price: "0.00000025", cache_read_price: null, effective_price: 0.08,
    uptime_last_30m: 98, quantization: "fp8", max_completion_tokens: 131072,
    supports_required_tool_choice: false, supports_implicit_caching: false,
    region: "SG", tokens_per_second: 20, allowed: true },
  { provider_name: "DeepInfra", context_length: 1048576, prompt_price: "0.00000015",
    completion_price: "0.0000005", cache_read_price: null, effective_price: 0.16,
    uptime_last_30m: 96, quantization: null, max_completion_tokens: null,
    supports_required_tool_choice: true, supports_implicit_caching: false,
    region: "US", tokens_per_second: 55, allowed: true },
  { provider_name: "Morph", context_length: 1048576, prompt_price: "0.00000015",
    completion_price: "0.0000005", cache_read_price: null, effective_price: 0.16,
    uptime_last_30m: 59, quantization: null, max_completion_tokens: null,
    supports_required_tool_choice: true, supports_implicit_caching: false,
    region: null, tokens_per_second: 92, allowed: true },
];

const MODEL = "z-ai/glm-5.3-flash";

function withTree(opts: { endpoints?: ModelEndpointDto[]; gateway?: boolean; failEndpoints?: boolean; providerRegion?: string | null; restricted?: Record<string, string[]> } = {}) {
  const { endpoints = ENDPOINTS, gateway = true, failEndpoints = false, providerRegion = null, restricted = {} } = opts;
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "get_provider_settings")
      return Promise.resolve({ server_url: "https://openrouter.ai/api/v1", model: MODEL, source: "project" });
    if (cmd === "list_models")
      return Promise.resolve([{ id: MODEL, context_length: 1048576, prompt_price: "0.000000075", completion_price: "0.00000025" }]);
    if (cmd === "provider_is_gateway") return Promise.resolve(gateway);
    if (cmd === "provider_region") return Promise.resolve(providerRegion);
    if (cmd === "list_model_endpoints")
      return failEndpoints ? Promise.reject("network down") : Promise.resolve(endpoints);
    // The stored allow-lists, absent for an unrestricted model and `[]` for one
    // with every upstream unchecked.
    if (cmd === "list_allowed_providers") return Promise.resolve(restricted);
    if (cmd === "set_allowed_providers") return Promise.resolve({ text: "ok", level: "success" });
    return Promise.resolve(undefined);
  });
}

describe("ProviderPanel model tree", () => {
  it("expands a model into its source providers, cheapest first", async () => {
    withTree();
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    // Each child row is a checkbox labelled "<model> <provider>".
    const zai = await findByLabelText(`${MODEL} Z.AI`);
    const deepinfra = await findByLabelText(`${MODEL} DeepInfra`);
    expect((zai as HTMLInputElement).checked).toBe(true);
    // Z.AI at $0.075/M must sort above DeepInfra at $0.150/M.
    expect(zai.compareDocumentPosition(deepinfra) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("orders upstreams by effective price, not input price", async () => {
    // Z.AI: cheapest input, but no cache discount → dearest per round trip.
    withTree({ endpoints: [
      { ...ENDPOINTS[0], effective_price: 0.3 },
      { ...ENDPOINTS[1], effective_price: 0.02 },
    ] });
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    const zai = await findByLabelText(`${MODEL} Z.AI`);
    const deepinfra = await findByLabelText(`${MODEL} DeepInfra`);
    expect(deepinfra.compareDocumentPosition(zai) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("expanding does not also switch to the model", async () => {
    withTree();
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("list_model_endpoints", expect.anything()));
    expect(invokeMock).not.toHaveBeenCalledWith("apply_provider", expect.anything());
  });

  it("gives the expander a hit strip taller than its glyph", async () => {
    withTree();
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    // A near miss on a 9px triangle used to land on the row and switch model.
    const exp = (await findByLabelText(`expand ${MODEL}`)) as HTMLElement;
    expect(exp.style.alignSelf).toBe("stretch");
    expect(parseInt(exp.style.width, 10)).toBeGreaterThanOrEqual(18);
  });

  it("still switches model when the row itself is clicked", async () => {
    withTree();
    const { findByTestId } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    // The row carries the model id as its test id; the expander sits inside it.
    fireEvent.click(await findByTestId(`model-row-${MODEL}`));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("apply_provider", expect.objectContaining({ model: MODEL }))
    );
  });

  it("unchecking one provider materialises the rest rather than allowing only it", async () => {
    withTree();
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    fireEvent.click(await findByLabelText(`${MODEL} Morph`));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({
          sessionId: "s1",
          serverUrl: "https://openrouter.ai/api/v1",
          model: MODEL,
          allowed: ["Z.AI", "DeepInfra"],
        })
      )
    );
  });

  it("re-checking the last provider stores unrestricted, not a full list", async () => {
    withTree({ endpoints: [
      { ...ENDPOINTS[0], allowed: true },
      { ...ENDPOINTS[1], allowed: true },
      { ...ENDPOINTS[2], allowed: false },
    ] });
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    fireEvent.click(await findByLabelText(`${MODEL} Morph`));
    // `null` is unrestricted, and it is what removes the stored entry. `[]` is
    // now the opposite state — every upstream ruled out — so it can no longer
    // stand for this one.
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({ allowed: null })
      )
    );
  });

  it("keys same-name endpoints by allow_key, not provider_name", async () => {
    withTree({ endpoints: [
      { ...ENDPOINTS[0], provider_name: "Sail Research", allow_key: "sail-research/fp4/us", variant: "fp4/us" },
      { ...ENDPOINTS[1], provider_name: "Sail Research", allow_key: "sail-research/fp4", variant: "fp4" },
      ENDPOINTS[2],
    ] });
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await findByLabelText(`${MODEL} Sail Research fp4/us`);
    fireEvent.click(await findByLabelText(`${MODEL} Sail Research fp4`));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({ allowed: ["sail-research/fp4/us", "Morph"] })
      )
    );
  });

  it("toggling a name-keyed row toggles its whole provider group", async () => {
    withTree({ endpoints: [
      { ...ENDPOINTS[0], provider_name: "Fireworks", allow_key: "Fireworks", variant: null },
      { ...ENDPOINTS[1], provider_name: "Fireworks", allow_key: "fireworks/us", variant: "us" },
      ENDPOINTS[2],
    ] });
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    fireEvent.click(await findByLabelText(`${MODEL} Fireworks`));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({ allowed: ["Morph"] })
      )
    );
    expect((await findByLabelText(`${MODEL} Fireworks us`) as HTMLInputElement).checked).toBe(false);
  });

  it("fetches a model's providers once and keeps them across collapse", async () => {
    withTree();
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await findByLabelText(`${MODEL} Z.AI`);
    fireEvent.click(await findByLabelText(`collapse ${MODEL}`));
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await findByLabelText(`${MODEL} Z.AI`);
    const calls = invokeMock.mock.calls.filter((c: unknown[]) => c[0] === "list_model_endpoints");
    expect(calls).toHaveLength(1);
  });

  it("shows each upstream's region beside its prices", async () => {
    withTree();
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    const row = (await findByLabelText(`${MODEL} Z.AI`)).closest("label")!;
    expect(row.textContent).toContain("SG");
    const us = (await findByLabelText(`${MODEL} DeepInfra`)).closest("label")!;
    expect(us.textContent).toContain("US");
  });

  it("marks an upstream that publishes no location rather than leaving it blank", async () => {
    // Under a data-sovereignty rule an unknown location is a refusal, so the
    // cell has to say something — a blank reads as "no data worth showing".
    withTree();
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    const row = (await findByLabelText(`${MODEL} Morph`)).closest("label")!;
    expect(row.textContent).toContain("\u2014");
  });

  it("a direct provider's model rows carry the provider's own region", async () => {
    withTree({ gateway: false, providerRegion: "CN" });
    const { findByTestId } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    const row = await findByTestId(`model-row-${MODEL}`);
    await waitFor(() => expect(row.textContent).toContain("CN"));
  });

  it("a gateway's model rows leave the region to the upstreams underneath", async () => {
    // One model id routes to upstreams in different countries; answering at
    // this level would be picking one of them at random.
    withTree({ gateway: true, providerRegion: "US" });
    const { findByTestId } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    const row = await findByTestId(`model-row-${MODEL}`);
    await waitFor(() => expect(row.textContent).toContain("\u2014"));
    expect(row.textContent).not.toContain("US");
  });

  it("offers no expander when the provider is not a gateway", async () => {
    withTree({ gateway: false });
    const { queryByLabelText, findByText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    await findByText(MODEL);
    expect(queryByLabelText(`expand ${MODEL}`)).toBeNull();
  });

  // Cortecs answers the same question with slugs and nothing else: no price
  // (it prices the model, in EUR, not the upstream), no uptime, no
  // quantization. The rows must still list and still toggle — a panel that
  // renders NaN or drops them would make the gateway look like one backend.
  it("lists slug-only rows from a gateway that publishes no per-upstream figures", async () => {
    const CORTECS = [
      { provider_name: "tensorix", context_length: null, prompt_price: null,
        completion_price: null, cache_read_price: null, effective_price: null,
        uptime_last_30m: null, quantization: null,
        max_completion_tokens: null, supports_required_tool_choice: null,
        supports_implicit_caching: null, region: null, tokens_per_second: null,
        allowed: true },
      { provider_name: "berget", context_length: null, prompt_price: null,
        completion_price: null, cache_read_price: null, effective_price: null,
        uptime_last_30m: null, quantization: null,
        max_completion_tokens: null, supports_required_tool_choice: null,
        supports_implicit_caching: null, region: null, tokens_per_second: null,
        allowed: true },
    ];
    withTree({ endpoints: CORTECS });
    const { findByLabelText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await findByLabelText(`${MODEL} tensorix`);
    // Unchecking one stores the rest — the same restriction flow as OpenRouter,
    // over strings the gateway spells as slugs rather than display names.
    fireEvent.click(await findByLabelText(`${MODEL} berget`));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({ allowed: ["tensorix"] })
      )
    );
  });

  it("names why the catalog could not be read instead of blaming the gateway", async () => {
    withTree({ failEndpoints: true });
    const { findByLabelText, findByText, queryByText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    // The failure's own words, on the row — and not the "gateway lists none"
    // sentence, which is a claim about the gateway a failed fetch cannot make.
    await findByText(/could not list upstreams: network down/);
    expect(queryByText(/the gateway lists no upstreams/)).toBeNull();
  });

  it("retries a failed catalog fetch in place", async () => {
    withTree({ failEndpoints: true });
    const { findByLabelText, findByText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await findByText(/could not list upstreams/);
    withTree(); // the network comes back
    fireEvent.click(screen.getByText("retry"));
    await findByLabelText(`${MODEL} Z.AI`);
    expect(screen.queryByText(/could not list upstreams/)).toBeNull();
  });

  it("does not keep a failed fetch as the row's answer", async () => {
    withTree({ failEndpoints: true });
    const { findByLabelText, findByText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await findByText(/could not list upstreams/);
    // Re-expanding asks again: a transient failure must not freeze the row.
    fireEvent.click(await findByLabelText(`collapse ${MODEL}`));
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await waitFor(() =>
      expect(
        invokeMock.mock.calls.filter((c: unknown[]) => c[0] === "list_model_endpoints")
      ).toHaveLength(2)
    );
  });
});

// --- an upstream's own record, and the figure that separates them ----------
//
// A model id is not one backend. The inspector used to answer for the model row
// alone, which left the level the choice is actually made on — the upstream,
// with its own price, region and speed — with no record at all.

describe("ProviderPanel upstream detail", () => {
  const renderPanel = () =>
    render(<ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />);

  /** Does `a` precede `b` in the document? The order the rows are drawn in. */
  const precedes = (a: Element, b: Element) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("shows the upstream's own record while the pointer is over its row", async () => {
    withTree();
    const { findByLabelText, getByLabelText } = renderPanel();
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    const row = (await findByLabelText(`${MODEL} DeepInfra`)).closest("label") as HTMLElement;
    fireEvent.mouseEnter(row);
    const inspector = getByLabelText("Row detail");
    // Its own figures, none of which the model's record carries: 55 tok/s,
    // $0.150/M in, and the country it runs in.
    expect(inspector.textContent).toContain("DeepInfra");
    expect(inspector.textContent).toContain("55");
    expect(inspector.textContent).toContain("0.15");
    expect(inspector.textContent).toContain("US");
    // The id it serves stays in view — an upstream is not a model.
    expect(inspector.textContent).toContain(MODEL);
    // Leaving the row puts the inspector back to answering for nothing, rather
    // than leaving the last row's record standing.
    fireEvent.mouseLeave(row);
    expect(getByLabelText("Row detail").textContent).not.toContain("DeepInfra");
  });

  it("carries a tokens-per-second cell and orders the rows by it", async () => {
    withTree();
    const { findByLabelText, findByText } = renderPanel();
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    const zai = await findByLabelText(`${MODEL} Z.AI`);
    const deepinfra = await findByLabelText(`${MODEL} DeepInfra`);
    const morph = await findByLabelText(`${MODEL} Morph`);
    // Cheapest first is still the default: Z.AI's $0.075/M leads.
    expect(precedes(zai, morph)).toBe(true);
    // Each row carries its own figure with its unit — the header that used to
    // name these columns is gone, so the cell says what it is.
    expect((zai.closest("label") as HTMLElement).textContent).toContain("20 t/s");
    expect((morph.closest("label") as HTMLElement).textContent).toContain("92 t/s");
    fireEvent.click(await findByText("tok/s"));
    // Fastest first is the opposite end of the same three rows, and the row
    // with no figure sinks rather than sorting as a zero.
    expect(precedes(morph, deepinfra)).toBe(true);
    expect(precedes(deepinfra, zai)).toBe(true);
  });
});

// --- one box for every upstream behind a model, and range selection -------
//
// A model's upstream list is the reason the panel has a second level at all,
// and picking it one row at a time is the thing this covers: the model row's
// box speaks for all of them, and a shift+click speaks for a run of them.

describe("ProviderPanel bulk provider selection", () => {
  const renderPanel = () =>
    render(<ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />);

  it("deselects every upstream from the model row's box", async () => {
    withTree();
    const { findByLabelText } = renderPanel();
    fireEvent.click(await findByLabelText(`all providers for ${MODEL}`));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({ sessionId: "s1", model: MODEL, allowed: [] })
      )
    );
  });

  it("selects them all again from a model with none checked", async () => {
    withTree({ restricted: { [MODEL]: [] } });
    const { findByLabelText } = renderPanel();
    const box = (await findByLabelText(`all providers for ${MODEL}`)) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({ model: MODEL, allowed: null })
      )
    );
  });

  it("shows a partly restricted model as indeterminate rather than checked", async () => {
    withTree({ restricted: { [MODEL]: ["Z.AI"] } });
    const { findByLabelText } = renderPanel();
    const box = (await findByLabelText(`all providers for ${MODEL}`)) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.indeterminate).toBe(true);
  });

  it("reads the box's state without expanding the model", async () => {
    // The whole point of the bulk read: a collapsed row's box still says
    // whether its upstreams are restricted, and no catalog was fetched for it.
    withTree({ restricted: { [MODEL]: [] } });
    const { findByLabelText } = renderPanel();
    await findByLabelText(`all providers for ${MODEL}`);
    expect(invokeMock.mock.calls.filter((c: unknown[]) => c[0] === "list_model_endpoints")).toHaveLength(0);
  });

  it("still asks the catalog after the box was clicked on a collapsed row", async () => {
    // The box speaks for every upstream, so it is clickable before the row was
    // ever expanded. That click must not stand in for the fetch: an empty
    // `endpoints` entry reads as "the gateway lists none", and the row would
    // never ask the catalog at all.
    withTree();
    const { findByLabelText, queryByText } = renderPanel();
    fireEvent.click(await findByLabelText(`all providers for ${MODEL}`));
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    await findByLabelText(`${MODEL} Z.AI`);
    expect(queryByText(/the gateway lists no upstreams/)).toBeNull();
  });

  it("offers no model box for a provider that is not a gateway", async () => {
    withTree({ gateway: false });
    const { queryByLabelText, findByText } = renderPanel();
    await findByText(MODEL);
    expect(queryByLabelText(`all providers for ${MODEL}`)).toBeNull();
  });

  it("shift+clicking an upstream clears the run from the anchor to it", async () => {
    withTree();
    const { findByLabelText } = renderPanel();
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    // DeepInfra is the anchor; Morph extends the run to itself. Both go off,
    // and Z.AI — outside the run — stays on.
    fireEvent.click(await findByLabelText(`${MODEL} DeepInfra`));
    fireEvent.click(await findByLabelText(`${MODEL} Morph`), { shiftKey: true });
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({ allowed: ["Z.AI"] })
      )
    );
  });

  it("shift+clicking fills a run of unchecked upstreams too", async () => {
    withTree({ endpoints: [
      { ...ENDPOINTS[0], allowed: true },
      { ...ENDPOINTS[1], allowed: false },
      { ...ENDPOINTS[2], allowed: false },
    ] });
    const { findByLabelText } = renderPanel();
    fireEvent.click(await findByLabelText(`expand ${MODEL}`));
    fireEvent.click(await findByLabelText(`${MODEL} DeepInfra`));
    fireEvent.click(await findByLabelText(`${MODEL} Morph`), { shiftKey: true });
    await waitFor(() =>
      // Every upstream is allowed again, which is stored as no restriction at
      // all rather than as a list that goes stale as the gateway adds one.
      expect(invokeMock).toHaveBeenCalledWith(
        "set_allowed_providers",
        expect.objectContaining({ allowed: null })
      )
    );
  });
});

// The list carries a single price column, and it is the effective price —
// the figure the machine's real workload pays, where a cheap input price can
// still be the expensive row. The raw input/output prices moved to the inspector.
describe("ProviderPanel effective-price column", () => {
  it("puts the effective price in the list's price column and sorts by it", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_provider_settings")
        return Promise.resolve({ server_url: "http://localhost:8080", model: "m0", source: "project" });
      if (cmd === "list_models")
        return Promise.resolve([
          { id: "alpha", context_length: 4096, prompt_price: null, completion_price: null, effective_price: 0.0551 },
          { id: "zulu", context_length: 4096, prompt_price: null, completion_price: null, effective_price: 0.0117 },
        ]);
      return Promise.resolve(undefined);
    });
    const { findByText } = render(
      <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={vi.fn()} />
    );
    await findByText("alpha");
    const ids = () => screen.getAllByTestId(/^model-row-/).map((r) => r.getAttribute("data-testid"));
    // Default sort is by name, so alpha (the pricier row) leads.
    expect(ids()).toEqual(["model-row-alpha", "model-row-zulu"]);
    // The price cell carries the effective price — neither input nor output.
    expect(screen.getByTestId("model-row-alpha").textContent).toContain("0.0551");
    // Clicking the price key sorts ascending: the cheaper zulu row moves first.
    fireEvent.click(screen.getByText("price"));
    expect(ids()).toEqual(["model-row-zulu", "model-row-alpha"]);
  });
});

// RTL coverage behind the guard's substring-only floor.
it("ProviderPanel renders as a labeled dialog and closes on Escape", async () => {
  const onClose = vi.fn();
  const { findByText, getByRole } = render(
    <ProviderPanel sessionId="s1" cwd="/p" onApplied={vi.fn()} onClose={onClose} />
  );
  await findByText("model-a");
  expect(getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});
