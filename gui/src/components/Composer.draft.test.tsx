import { vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";

vi.mock("@tauri-apps/api/core", () => ({ invoke: () => Promise.resolve([]) }));

import { Composer } from "./Composer";

const box = (key: string) => {
  const r = render(<Composer onSend={() => {}} onCancel={() => {}} busy={false} draftKey={key} />);
  return { ...r, ta: r.getByPlaceholderText(/Send a message/) as HTMLTextAreaElement };
};

beforeEach(() => sessionStorage.clear());

it("gives a closed tab's draft back once, to the same key only", () => {
  const a = box("k1");
  fireEvent.change(a.ta, { target: { value: "unsent" } });
  a.unmount();
  const other = box("k2");
  expect(other.ta.value).toBe("");
  other.unmount();
  const again = box("k1");
  expect(again.ta.value).toBe("unsent");
  // Taken, not shared: a second composer on the key starts empty.
  expect(sessionStorage.getItem("k1")).toBeNull();
});

it("parks the draft when the page goes away", () => {
  const a = box("k1");
  fireEvent.change(a.ta, { target: { value: "unsent" } });
  window.dispatchEvent(new Event("pagehide"));
  expect(sessionStorage.getItem("k1")).toBe("unsent");
});
