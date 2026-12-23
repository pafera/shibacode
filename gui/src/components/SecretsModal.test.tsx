import { vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: any[]) => invokeMock(...a) }));

import { render, fireEvent, waitFor } from "@testing-library/react";
import { SecretsModal } from "./SecretsModal";

const ROWS = [
  { name: "STRIPE_KEY", plaintext: false, granted: true,
    program: "curl", hosts: ["api.stripe.com"], mode: "ask", mcp_servers: [], proxy: null },
  { name: "GH_TOKEN", plaintext: true, granted: false,
    program: null, hosts: [], mode: "ask", mcp_servers: [], proxy: null },
  { name: "PROXIED_KEY", plaintext: false, granted: true,
    program: "curl", hosts: ["api.stripe.com"], mode: "ask", mcp_servers: [],
    proxy: { upstream: "https://api.stripe.com", var: "STRIPE_BASE", inject: "bearer" } },
];

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation((cmd: string) => {
    if (cmd === "list_secrets") return Promise.resolve(ROWS);
    return Promise.resolve(undefined);
  });
});

const noop = () => {};

describe("SecretsModal", () => {
  it("lists stored secrets and flags the ungranted one", async () => {
    const { findByText } = render(<SecretsModal cwd="/p" onClose={noop} />);
    expect(await findByText("STRIPE_KEY")).toBeTruthy();
    expect(await findByText(/not granted in this project/)).toBeTruthy();
  });

  it("flags a value that fell back to plaintext", async () => {
    const { findByText } = render(<SecretsModal cwd="/p" onClose={noop} />);
    expect(await findByText("plaintext")).toBeTruthy();
  });

  it("adding sends save_secret then save_grant", async () => {
    const { findByText, getByLabelText } = render(<SecretsModal cwd="/p" onClose={noop} />);
    fireEvent.click(await findByText("+ Add"));
    fireEvent.change(getByLabelText("secret name"), { target: { value: "NEW_KEY" } });
    fireEvent.change(getByLabelText("secret value"), { target: { value: "sk-live-123456789" } });
    fireEvent.change(getByLabelText("allowed program"), { target: { value: "curl" } });
    fireEvent.click(await findByText("Save"));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("save_secret",
        { name: "NEW_KEY", value: "sk-live-123456789" });
      expect(invokeMock).toHaveBeenCalledWith("save_grant",
        { cwd: "/p", name: "NEW_KEY", program: "curl", hosts: [], mode: "ask", clearProxy: false, upstream: null, var: null, inject: null });
    });
  });

  // A half-filled proxy binding must error, not silently submit as no-proxy.
  it("a partial proxy binding errors instead of submitting", async () => {
    const { findByText, getByLabelText } = render(<SecretsModal cwd="/p" onClose={noop} />);
    fireEvent.click(await findByText("+ Add"));
    fireEvent.change(getByLabelText("secret name"), { target: { value: "NEW_KEY" } });
    fireEvent.change(getByLabelText("proxy upstream"), { target: { value: "https://api.stripe.com" } });
    fireEvent.change(getByLabelText("proxy env var"), { target: { value: "STRIPE_BASE" } });
    fireEvent.click(await findByText("Save"));
    expect(await findByText(/must be given together/)).toBeTruthy();
    expect(invokeMock).not.toHaveBeenCalledWith("save_grant", expect.anything());
    expect(invokeMock).not.toHaveBeenCalledWith("save_secret", expect.anything());
  });

  it("a complete proxy binding is included in the grant payload", async () => {
    const { findByText, getByLabelText } = render(<SecretsModal cwd="/p" onClose={noop} />);
    fireEvent.click(await findByText("+ Add"));
    fireEvent.change(getByLabelText("secret name"), { target: { value: "NEW_KEY" } });
    fireEvent.change(getByLabelText("proxy upstream"), { target: { value: "https://api.stripe.com" } });
    fireEvent.change(getByLabelText("proxy env var"), { target: { value: "STRIPE_BASE" } });
    fireEvent.change(getByLabelText("proxy inject"), { target: { value: "bearer" } });
    fireEvent.click(await findByText("Save"));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("save_grant", {
        cwd: "/p", name: "NEW_KEY", program: null, hosts: [], mode: "ask", clearProxy: false,
        upstream: "https://api.stripe.com", var: "STRIPE_BASE", inject: "bearer",
      });
    });
  });

  it("editing with a blank value updates only the grant", async () => {
    const { findByText, getAllByText, getByLabelText } = render(
      <SecretsModal cwd="/p" onClose={noop} />
    );
    await findByText("STRIPE_KEY");
    fireEvent.click(getAllByText("Edit")[0]);
    fireEvent.change(getByLabelText("allowed hosts"),
      { target: { value: "api.stripe.com, files.stripe.com" } });
    fireEvent.click(await findByText("Save"));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("save_grant", {
        cwd: "/p", name: "STRIPE_KEY", program: "curl",
        hosts: ["api.stripe.com", "files.stripe.com"], mode: "ask", clearProxy: false,
        upstream: null, var: null, inject: null,
      });
    });
    expect(invokeMock.mock.calls.some(([c]) => c === "save_secret")).toBe(false);
  });

  it("shows a proxied grant's binding in the row subtitle", async () => {
    const { findByText } = render(<SecretsModal cwd="/p" onClose={noop} />);
    expect(await findByText(/proxy https:\/\/api\.stripe\.com/)).toBeTruthy();
  });

  it("edit pre-fills the proxy fields from the row", async () => {
    const { findByText, getAllByText, getByLabelText } = render(
      <SecretsModal cwd="/p" onClose={noop} />
    );
    await findByText("PROXIED_KEY");
    fireEvent.click(getAllByText("Edit")[2]);
    expect((getByLabelText("proxy upstream") as HTMLInputElement).value).toBe("https://api.stripe.com");
    expect((getByLabelText("proxy env var") as HTMLInputElement).value).toBe("STRIPE_BASE");
    expect((getByLabelText("proxy inject") as HTMLInputElement).value).toBe("bearer");
  });

  // Clearing the proxy in place: checking the box sends clearProxy:true, no re-grant.
  it("clearing the proxy sends clearProxy and no proxy keys", async () => {
    const { findByText, getAllByText, getByLabelText } = render(
      <SecretsModal cwd="/p" onClose={noop} />
    );
    await findByText("PROXIED_KEY");
    fireEvent.click(getAllByText("Edit")[2]);
    fireEvent.click(getByLabelText("remove proxy binding"));
    fireEvent.click(await findByText("Save"));
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("save_grant", {
        cwd: "/p", name: "PROXIED_KEY", program: "curl", hosts: ["api.stripe.com"],
        mode: "ask", clearProxy: true, upstream: null, var: null, inject: null,
      });
    });
  });

  it("deleting asks first, then calls delete_secret", async () => {
    const { findByText, getAllByText } = render(<SecretsModal cwd="/p" onClose={noop} />);
    await findByText("STRIPE_KEY");
    fireEvent.click(getAllByText("❌ Delete")[0]);
    fireEvent.click(await findByText("Delete"));
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith("delete_secret", { cwd: "/p", name: "STRIPE_KEY" })
    );
  });

  // container.innerHTML can't see a controlled input's DOM `value`; the load-bearing
  // check is no input in the live document holding the credential (draft form unmounted).
  it("never renders a credential after saving", async () => {
    const { findByText, getByLabelText, container } = render(
      <SecretsModal cwd="/p" onClose={noop} />
    );
    fireEvent.click(await findByText("+ Add"));
    fireEvent.change(getByLabelText("secret name"), { target: { value: "NEW_KEY" } });
    fireEvent.change(getByLabelText("secret value"), { target: { value: "sk-live-123456789" } });
    fireEvent.click(await findByText("Save"));
    await waitFor(() => {
      expect(container.innerHTML).not.toContain("sk-live-123456789");
      const input = container.querySelector<HTMLInputElement>('[aria-label="secret value"]');
      expect(input?.value ?? "").toBe("");
    });
  });
});