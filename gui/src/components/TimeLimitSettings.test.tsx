import { createRef } from "react";
import { vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import TimeLimitSettings, { TimeLimitSettingsHandle } from "./TimeLimitSettings";
import { useSettingsStore } from "../stores/settings";

beforeEach(() => {
  invokeMock.mockReset();
  useSettingsStore.setState({ timeLimits: null });
});

function mockPrefill(fields: Record<string, unknown>) {
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "get_time_limit_settings") return Promise.resolve(fields);
    return Promise.resolve(undefined);
  });
}

describe("TimeLimitSettings", () => {
  /// The prefill is the *resolved* value, so an untouched field and one set to
  /// exactly the default are indistinguishable without the layer beside it.
  it("renders the layer each prefilled value came from", async () => {
    mockPrefill({
      bash: "120",
      check: "600",
      sources: { bash: "this project", check: "built-in default" },
    });
    render(<TimeLimitSettings cwd="/p" sessionId="s1" />);

    await waitFor(() => expect(screen.getByText("(this project)")).toBeTruthy());
    expect(screen.getByText("(built-in default)")).toBeTruthy();
    expect(screen.getByLabelText("Bash")).toHaveValue("120");
    expect(screen.getByLabelText("Check")).toHaveValue("600");
  });

  /// The marker describes the value in force, so an edited field must stop
  /// claiming it.
  it("drops the marker once the field is edited", async () => {
    mockPrefill({ bash: "120", sources: { bash: "this project" } });
    render(<TimeLimitSettings cwd="/p" sessionId="s1" />);
    await waitFor(() => expect(screen.getByText("(this project)")).toBeTruthy());

    const input = screen.getByLabelText("Bash") as HTMLInputElement;
    // React's controlled-input setter, so the onChange actually fires.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, "200");
    input.dispatchEvent(new Event("input", { bubbles: true }));

    await waitFor(() => expect(screen.getByText("(edited)")).toBeTruthy());
    expect(screen.queryByText("(this project)")).toBeNull();
  });

  /// Only touched fields are sent, so an untouched Apply cannot round-trip the
  /// resolved prefill — or the `sources` map — back into config.
  it("sends only the fields the user touched", async () => {
    mockPrefill({ bash: "120", check: "600", sources: { bash: "this project" } });
    const ref = createRef<TimeLimitSettingsHandle>();
    render(<TimeLimitSettings ref={ref} cwd="/p" sessionId="s1" />);
    await waitFor(() => expect(screen.getByLabelText("Bash")).toHaveValue("120"));

    await act(async () => ref.current?.apply());

    expect(invokeMock).toHaveBeenCalledWith("apply_time_limits", {
      sessionId: "s1",
      cwd: "/p",
      settings: {},
    });
  });

  /// 0 = wait forever, for the permission prompt alone.
  it("accepts 0 for the permission prompt", async () => {
    mockPrefill({ approval: "300", sources: {} });
    const ref = createRef<TimeLimitSettingsHandle>();
    render(<TimeLimitSettings ref={ref} cwd="/p" sessionId="s1" />);
    await waitFor(() => expect(screen.getByLabelText("Permission prompt")).toHaveValue("300"));
    fireEvent.change(screen.getByLabelText("Permission prompt"), { target: { value: "0" } });

    await act(async () => ref.current?.apply());

    expect(invokeMock).toHaveBeenCalledWith("apply_time_limits", {
      sessionId: "s1",
      cwd: "/p",
      settings: { approval: "0" },
    });
  });
});
