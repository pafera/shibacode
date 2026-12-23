import { vi } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import TabBar from "./TabBar";
import { useUiStore } from "../stores/ui";
import type { Tab } from "../types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => []) }));

function tab(cwd: string, title: string): Tab {
  return { id: `chat-${cwd}`, kind: "conversation", title, cwd };
}

/** TabBar is one section's strip; the DndContext lives in ContentArea. */
function renderBar(tabs: Tab[]) {
  return render(
    <DndContext>
      <TabBar tabs={tabs} activeTabId={tabs[0]?.id ?? null} isFocused />
    </DndContext>,
  );
}

describe("TabBar", () => {
  beforeEach(() => {
    useUiStore.setState({ tabs: [], activeTabId: null });
  });

  it("shows the folder name under the title, not the whole path", () => {
    renderBar([tab("/home/u/proj", "Fix login")]);
    expect(screen.getByText("proj")).toBeTruthy();
  });

  it("reads a Windows cwd's last segment (either separator)", () => {
    renderBar([tab("C:/Users/ada/my project", "Fix login")]);
    expect(screen.getByText("my project")).toBeTruthy();
    // Not the whole path and not the drive.
    expect(screen.queryByText("C:/Users/ada/my project")).toBeNull();
  });

  it("closes a tab from its × button", async () => {
    const t = tab("C:/proj", "Fix login");
    useUiStore.setState({ tabs: [t], activeTabId: t.id });
    renderBar([t]);
    fireEvent.click(screen.getByLabelText("Close Fix login"));
    await waitFor(() => expect(useUiStore.getState().tabs).toHaveLength(0));
  });
});
