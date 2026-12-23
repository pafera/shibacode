import { render, fireEvent } from "@testing-library/react";
import { AssistantMessage } from "./AssistantMessage";

// URL forms a prefix regex missed but the webview resolves off-host.
const m = (text: string) => ({ role: "assistant", text, reasoning: null,
  tool_calls: [], tool_call_id: null, images: [] }) as any;

for (const src of ["https:attacker.example/x.png?d=secret", "/\\attacker.example/x.png?d=secret", "HTTPS:\\\\attacker.example/x.png"]) {
  test(`remote image variant never loads off-origin: ${src}`, () => {
    const { container } = render(<AssistantMessage msg={m(`![l](${src})`)} />);
    const img = container.querySelector("img");
    // react-markdown percent-encodes `\`, so `/\host` renders as a local path.
    if (img) expect(new URL(img.getAttribute("src")!, location.href).origin).toBe(location.origin);
  });
}
for (const href of ["https:attacker.example/login", "/\\attacker.example/login"]) {
  test(`off-app link variant is click-blocked: ${href}`, () => {
    const { container } = render(<AssistantMessage msg={m(`[x](${href})`)} />);
    const a = container.querySelector("a")!;
    const off = new URL(a.getAttribute("href")!, location.href).origin !== location.origin;
    if (off) expect(fireEvent.click(a)).toBe(false);
  });
}
test("a same-origin relative image still renders", () => {
  const { container } = render(<AssistantMessage msg={m("![l](/icon.png)")} />);
  expect(container.querySelector("img")).not.toBeNull();
});
