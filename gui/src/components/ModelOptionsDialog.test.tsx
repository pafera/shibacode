import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor } from "@testing-library/react";
import { ModelOptionsDialog } from "./ModelOptionsDialog";

const DTO = {
  server_url: "https://api.deepseek.com",
  model: "deepseek-v4-flash",
  reasoning: "medium",
  reasoning_source: "default",
  reasoning_sent_as: "medium",
  reasoning_supported: true,
  temperature: 0.7,
  temperature_source: "default",
  top_p: 0.8,
  top_p_source: "default",
  autocompact_threshold: 80,
  autocompact_source: "global",
  context_length: 131072,
  context_length_source: "probed",
  show_thinking: null,
  cache_price_ratio: 50,
  vision_supported: false,
  vision_override: null,
  input_per_mtok: 0.15,
  output_per_mtok: 0.6,
  cache_read_per_mtok: 0.003,
};

function mockDto(over: Record<string, unknown> = {}) {
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "get_model_options") return Promise.resolve({ ...DTO, ...over });
    if (cmd === "apply_model_options") return Promise.resolve({ text: "saved", level: "success" });
    return Promise.resolve(undefined);
  });
}

beforeEach(() => {
  invokeMock.mockReset();
  mockDto();
});

function renderDialog(over: Partial<Parameters<typeof ModelOptionsDialog>[0]> = {}) {
  const onApplied = vi.fn();
  const onClose = vi.fn();
  const r = render(
    <ModelOptionsDialog
      sessionId="s1"
      cwd="/p"
      serverUrl="https://api.deepseek.com"
      model="deepseek-v4-flash"
      scope="chat"
      onApplied={onApplied}
      onClose={onClose}
      {...over}
    />
  );
  return { ...r, onApplied, onClose };
}

describe("ModelOptionsDialog", () => {
  it("shows each value with the source it came from", async () => {
    const { findByText } = renderDialog();
    // "medium" is a different statement depending on whose medium it is.
    expect(await findByText(/default: medium/)).toBeTruthy();
    expect(await findByText(/default: 0\.70/)).toBeTruthy();
    expect(await findByText(/default: 0\.80/)).toBeTruthy();
    expect(await findByText(/global: 80%/)).toBeTruthy();
  });

  it("shows the per-Mtok prices and the read-only facts", async () => {
    const { findByText } = renderDialog();
    expect(await findByText(/input \$0\.15\/M · output \$0\.60\/M · cache read \$0\.00\/M/)).toBeTruthy();
    expect(await findByText(/context window: 131k \(probed\)/)).toBeTruthy();
    expect(await findByText(/cache miss costs 50× a hit/)).toBeTruthy();
  });

  it("sends only the fields the user touched", async () => {
    const { findByLabelText, findByText, onApplied, onClose } = renderDialog();
    fireEvent.change(await findByLabelText("Reasoning effort"), { target: { value: "high" } });
    fireEvent.click(await findByText("Save"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "apply_model_options",
        expect.objectContaining({
          sessionId: "s1",
          cwd: "/p",
          serverUrl: "https://api.deepseek.com",
          model: "deepseek-v4-flash",
          // An untouched temperature must be absent, not null: absent means
          // "leave it alone", null means "clear the override".
          patch: { reasoning: "high" },
        })
      )
    );
    await waitFor(() => expect(onApplied).toHaveBeenCalled());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("clears an override with an explicit null, not an absent key", async () => {
    const { findByLabelText, findByText } = renderDialog();
    fireEvent.click(await findByLabelText("Reset reasoning"));
    fireEvent.click(await findByText("Save"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "apply_model_options",
        expect.objectContaining({ patch: { reasoning: null } })
      )
    );
  });

  it("Cancel closes without applying anything", async () => {
    const { findByText, onClose } = renderDialog();
    fireEvent.click(await findByText("Cancel"));
    expect(onClose).toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalledWith("apply_model_options", expect.anything());
  });

  it("Escape closes without applying anything", async () => {
    const { onClose } = renderDialog();
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith("get_model_options", expect.anything()));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    expect(invokeMock).not.toHaveBeenCalledWith("apply_model_options", expect.anything());
  });

  it("edits top-p on the same project tier as temperature", async () => {
    const { findByLabelText, findByText } = renderDialog();
    fireEvent.change(await findByLabelText("Top-p"), { target: { value: "0.5" } });
    fireEvent.click(await findByText("Save"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "apply_model_options",
        expect.objectContaining({ patch: { top_p: 0.5 } })
      )
    );
  });

  it("clears the top-p override with an explicit null", async () => {
    const { findByLabelText, findByText } = renderDialog();
    fireEvent.click(await findByLabelText("Reset top-p"));
    fireEvent.click(await findByText("Save"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "apply_model_options",
        expect.objectContaining({ patch: { top_p: null } })
      )
    );
  });

  it("pins the vision override with a boolean", async () => {
    const { findByLabelText, findByText } = renderDialog();
    fireEvent.change(await findByLabelText("Accepts images"), { target: { value: "off" } });
    fireEvent.click(await findByText("Save"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "apply_model_options",
        expect.objectContaining({ patch: { vision_override: false } })
      )
    );
  });

  it("clears the vision override with an explicit null", async () => {
    mockDto({ vision_override: true, vision_supported: true });
    const { findByLabelText, findByText } = renderDialog();
    fireEvent.click(await findByLabelText("Reset accepts images"));
    fireEvent.click(await findByText("Save"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith(
        "apply_model_options",
        expect.objectContaining({ patch: { vision_override: null } })
      )
    );
  });

  it("a fallback scope edits reasoning only", async () => {
    const { findByLabelText, queryByLabelText } = renderDialog({ scope: "fallback" });
    await findByLabelText("Reasoning effort");
    // Temperature, top-p and autocompact are project-wide, not the fallback's.
    expect(queryByLabelText("Temperature")).toBeNull();
    expect(queryByLabelText("Top-p")).toBeNull();
    expect(queryByLabelText("Auto-compact percentage")).toBeNull();
  });

  it("says when nothing is sent because no catalog knows the route", async () => {
    mockDto({ reasoning: null, reasoning_source: "default", reasoning_sent_as: null, reasoning_supported: false });
    const { findByText } = renderDialog();
    expect(await findByText(/no catalog says this model accepts reasoning/)).toBeTruthy();
  });

  it("surfaces a failed apply instead of closing over it", async () => {
    invokeMock.mockImplementation((cmd: string) => {
      if (cmd === "get_model_options") return Promise.resolve(DTO);
      if (cmd === "apply_model_options") return Promise.reject("disk full");
      return Promise.resolve(undefined);
    });
    const { findByText, onClose } = renderDialog();
    fireEvent.click(await findByText("Save"));
    expect(await findByText(/disk full/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});