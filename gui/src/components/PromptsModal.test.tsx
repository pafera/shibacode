import { vi } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { PromptsModal } from "./PromptsModal";

const invokeMock = vi.fn().mockResolvedValue([]);
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

describe("PromptsModal", () => {
  it("renders the prompt list", async () => {
    invokeMock.mockResolvedValue([
      { title: "Test Prompt", text: "hello world" },
      { title: "Another", text: "foo bar" },
    ]);
    const onFill = vi.fn();
    const onClose = vi.fn();
    const { findByText } = render(
      <PromptsModal open={true} onClose={onClose} onFill={onFill} onSubmit={vi.fn()} />
    );
    expect(await findByText("Test Prompt")).toBeTruthy();
    expect(await findByText("Another")).toBeTruthy();
  });

  it("click on a prompt calls onFill", async () => {
    invokeMock.mockResolvedValue([
      { title: "Test Prompt", text: "hello world" },
    ]);
    const onFill = vi.fn();
    const onClose = vi.fn();
    const { findByText } = render(
      <PromptsModal open={true} onClose={onClose} onFill={onFill} onSubmit={vi.fn()} />
    );
    const promptEl = await findByText("Test Prompt");
    fireEvent.click(promptEl);
    expect(onFill).toHaveBeenCalledWith("hello world");
    expect(onClose).toHaveBeenCalled();
  });

  it("click Submit calls onSubmit", async () => {
    invokeMock.mockResolvedValue([
      { title: "Test Prompt", text: "hello world" },
    ]);
    const onSubmit = vi.fn();
    const onClose = vi.fn();
    const { findByText } = render(
      <PromptsModal open={true} onClose={onClose} onFill={vi.fn()} onSubmit={onSubmit} />
    );
    const submitBtn = await findByText("Submit");
    fireEvent.click(submitBtn);
    expect(onSubmit).toHaveBeenCalledWith("hello world");
    expect(onClose).toHaveBeenCalled();
  });

  it("shows empty state when no prompts", async () => {
    invokeMock.mockResolvedValue([]);
    const { findByText } = render(
      <PromptsModal open={true} onClose={vi.fn()} onFill={vi.fn()} onSubmit={vi.fn()} />
    );
    expect(await findByText(/No prompts yet/)).toBeTruthy();
  });

  it("New button opens the form", async () => {
    invokeMock.mockResolvedValue([]);
    const { getByText, findByPlaceholderText } = render(
      <PromptsModal open={true} onClose={vi.fn()} onFill={vi.fn()} onSubmit={vi.fn()} />
    );
    fireEvent.click(getByText("+ New"));
    expect(await findByPlaceholderText("Prompt title")).toBeTruthy();
    expect(await findByPlaceholderText("Prompt text")).toBeTruthy();
  });
});
