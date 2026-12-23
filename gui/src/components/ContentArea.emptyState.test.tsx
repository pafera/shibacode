import { vi } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";
import ContentArea from "./ContentArea";
import { useUiStore } from "../stores/ui";
import { useDomainStore } from "../stores/domain";
import { SessionInfo } from "../types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => []) }));
vi.mock("./ConversationPane", () => ({
  ConversationPane: () => <div data-testid="conversation-pane" />,
}));

const session: SessionInfo = {
  path: "/a/session-1.json",
  cwd: "/a",
  id: "s1",
  model: "test-model",
  created_unix: 1,
  updated_unix: 2,
  messages_count: 4,
  first_user_preview: "Fix the login bug",
  turns_count: 2,
};

describe("ContentArea empty state", () => {
  beforeEach(() => {
    useUiStore.setState({ tabs: [], activeTabId: null });
    useDomainStore.setState({ recentSessions: [session], recentSessionsLoading: false });
  });

  it("puts no section box over the recent-sessions panel", () => {
    render(<ContentArea />);
    expect(screen.getByRole("list", { name: "Recent sessions" })).toBeVisible();
    // A section box is absolutely positioned over the whole area, so rendering
    // one here would sit on top of the list and eat every row click.
    expect(screen.queryByTestId("pane-slot")).toBeNull();
  });

  it("reopens a session when its row is clicked", () => {
    render(<ContentArea />);
    fireEvent.click(screen.getByRole("listitem", { name: "Open session: Fix the login bug" }));

    const [tab] = useUiStore.getState().tabs;
    expect(tab.kind).toBe("conversation");
    expect(tab.sessionPath).toBe(session.path);
    expect(useUiStore.getState().activeTabId).toBe(tab.id);
  });

  it("renders the section box again once a tab is open", () => {
    useUiStore.getState().openConversation(session, session.cwd);
    render(<ContentArea />);
    expect(screen.getByTestId("pane-slot")).toBeInTheDocument();
    expect(screen.getByTestId("conversation-pane")).toBeInTheDocument();
  });
});
