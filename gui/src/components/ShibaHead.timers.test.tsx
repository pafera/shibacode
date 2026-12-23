import { render } from "@testing-library/react";
import { ShibaHead } from "./ShibaHead";

afterEach(() => vi.restoreAllMocks());

function periods(thinking: boolean) {
  const spy = vi.spyOn(globalThis, "setInterval");
  const { unmount } = render(<ShibaHead thinking={thinking} />);
  const p = spy.mock.calls.map((c) => c[1]);
  unmount();
  return p;
}

it("idle does not schedule 100ms ticks", () => {
  expect(periods(false)).not.toContain(100);
});

it("thinking ticks at 100ms", () => {
  expect(periods(true)).toContain(100);
});
