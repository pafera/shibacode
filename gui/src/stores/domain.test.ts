import { useDomainStore } from "./domain";
import { vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async (cmd: string) =>
    cmd === "list_projects"
      ? [{ cwd: "/p", name: "p", session_count: 1, last_updated_unix: 1 }]
      : []),
}));

test("loadProjects populates the store", async () => {
  await useDomainStore.getState().loadProjects();
  expect(useDomainStore.getState().projects[0].name).toBe("p");
});
