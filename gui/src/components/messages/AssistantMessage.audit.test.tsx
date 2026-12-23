import { render, fireEvent } from "@testing-library/react";
import { AssistantMessage } from "./AssistantMessage";

// A same-origin relative link (the shape models emit for file
// references) must not navigate the main webview — tauri serves index.html for
// any unknown path, so the click reloads the whole app.
const m = (text: string) => ({ role: "assistant", text, reasoning: null,
  tool_calls: [], tool_call_id: null, images: [] }) as any;

for (const href of ["src/main.rs", "./README.md", "/Users/me/x.rs"]) {
  test(`relative file link does not navigate the app webview: ${href}`, () => {
    const { container } = render(<AssistantMessage msg={m(`[f](${href})`)} />);
    const a = container.querySelector("a")!;
    // fireEvent returns false iff preventDefault() was called.
    expect(fireEvent.click(a)).toBe(false);
  });
}
test("in-page #fragment link is still allowed", () => {
  const { container } = render(<AssistantMessage msg={m("[s](#sec)")} />);
  expect(fireEvent.click(container.querySelector("a")!)).toBe(true);
});
