import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { OnboardingPanel } from "./OnboardingPanel";
import { onboardingCompleted, setOnboardingCompleted } from "../lib/onboarding";

const m = vi.hoisted(() => ({
  getProviderSettings: vi.fn(),
  providerSetupNeeded: vi.fn(),
}));
vi.mock("../bridge/commands", () => m);

// The provider step *is* the existing panel; stub it so this file tests the
// walkthrough's own wiring (which step, what it persists) rather than
// re-testing the picker.
const providerPanel = vi.hoisted(() => ({ onApplied: null as null | ((o: unknown) => void), onClose: null as null | (() => void) }));
vi.mock("./ProviderPanel", () => ({
  ProviderPanel: (props: { onApplied: (o: unknown) => void; onClose: () => void }) => {
    providerPanel.onApplied = props.onApplied;
    providerPanel.onClose = props.onClose;
    return <div data-testid="provider-panel" />;
  },
}));

describe("OnboardingPanel", () => {
  beforeEach(() => {
    setOnboardingCompleted(false);
    m.getProviderSettings.mockReset();
    m.providerSetupNeeded.mockReset();
    m.getProviderSettings.mockResolvedValue({
      server_url: "https://api.deepseek.com",
      model: "deepseek-chat",
      source: "project",
      reasoning: null,
      temperature: null,
      effective_temperature: 0.7,
      autocompact_threshold: null,
      prune_floor_tokens: null,
    });
    m.providerSetupNeeded.mockResolvedValue(false);
  });

  it("opens on a welcome step that explains what happens next", () => {
    render(<OnboardingPanel sessionId={null} cwd="/repo" onApplied={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("Welcome to shibacode")).toBeInTheDocument();
    expect(screen.getByText("/repo")).toBeInTheDocument();
    // The key path is stated up front, since it is the step users hesitate on.
    expect(screen.getByText(/system keyring/)).toBeInTheDocument();
  });

  // The reuse the finding asks for: the middle step is the existing picker,
  // not a second provider/model implementation.
  it("hands the provider step to the existing ProviderPanel", () => {
    render(<OnboardingPanel sessionId={null} cwd="/repo" onApplied={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText("Choose a provider"));
    expect(screen.getByTestId("provider-panel")).toBeInTheDocument();
  });

  it("reports the applied provider and model, and marks onboarding done", async () => {
    const onApplied = vi.fn();
    const onClose = vi.fn();
    render(<OnboardingPanel sessionId={null} cwd="/repo" onApplied={onApplied} onClose={onClose} />);
    fireEvent.click(screen.getByText("Choose a provider"));
    providerPanel.onApplied!({ text: "switched", level: "success" });

    await waitFor(() => expect(screen.getByText("You're set up")).toBeInTheDocument());
    expect(onApplied).toHaveBeenCalled();
    expect(screen.getByText("deepseek-chat")).toBeInTheDocument();
    expect(screen.getByText("https://api.deepseek.com")).toBeInTheDocument();

    expect(onboardingCompleted()).toBe(false);
    fireEvent.click(screen.getByText("Start"));
    expect(onClose).toHaveBeenCalled();
    expect(onboardingCompleted()).toBe(true);
  });

  // Closing the picker without applying must still land somewhere that says
  // how to come back, instead of the dialog vanishing.
  it("explains how to return when the picker is closed without applying", async () => {
    render(<OnboardingPanel sessionId={null} cwd="/repo" onApplied={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByText("Choose a provider"));
    providerPanel.onClose!();

    await waitFor(() => expect(screen.getByText("Setup not finished")).toBeInTheDocument());
    expect(screen.getByText(/No provider was applied/)).toBeInTheDocument();
    expect(screen.getByText("Back to the picker")).toBeInTheDocument();
  });

  // Dismissing counts as completion for the flag: a walkthrough that reopens
  // every launch after "Not now" is the thing the flag exists to prevent.
  it("records completion when dismissed with Not now", () => {
    const onClose = vi.fn();
    render(<OnboardingPanel sessionId={null} cwd="/repo" onApplied={vi.fn()} onClose={onClose} />);
    fireEvent.click(screen.getByText("Not now"));
    expect(onClose).toHaveBeenCalled();
    expect(onboardingCompleted()).toBe(true);
  });
});

// RTL coverage behind the guard's substring-only floor.
it("OnboardingPanel welcome step renders as a labeled dialog and closes on Escape", () => {
  const onClose = vi.fn();
  render(<OnboardingPanel sessionId={null} cwd="/repo" onApplied={vi.fn()} onClose={onClose} />);
  expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});
