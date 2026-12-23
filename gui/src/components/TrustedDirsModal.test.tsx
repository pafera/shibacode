import { vi } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import { TrustedDirsModal } from "./TrustedDirsModal";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

/** The modal's editor: clicking a rule opens a FileBrowserPanel on its folder. */
describe("TrustedDirsModal", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === "list_approved_directories") return ["C:/Users/ada/work"];
      if (cmd === "list_approved_subdirectories") return ["C:/Users/ada/work/sub"];
      if (cmd === "list_approved_files") return [];
      return [];
    });
  });

  it("opens the editor on a Windows rule's own folder", async () => {
    render(<TrustedDirsModal cwd="C:/Users/ada/work" onClose={() => {}} />);

    const dir = await screen.findByText("C:/Users/ada/work");
    fireEvent.click(dir);

    // The editor browses the parent of the clicked rule, and its breadcrumbs
    // read from the drive root — not "/C:/Users/ada".
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("list_directory", { path: "C:/Users/ada" }),
    );
    expect(screen.getByText("C:")).toBeTruthy();
  });

  it("opens the editor on a subdirectory rule's absolute path", async () => {
    render(<TrustedDirsModal cwd="C:/Users/ada/work" onClose={() => {}} />);

    const sub = await screen.findByText("C:/Users/ada/work/sub");
    fireEvent.click(sub);

    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("list_directory", { path: "C:/Users/ada/work" }),
    );
  });
});
