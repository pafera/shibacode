import { render } from "@testing-library/react";
import { AssistantMessage } from "./AssistantMessage";

it("renders no anchor for a blanked or empty URL", () => {
  const text = "[a](javascript:alert(1)) [b]() [c](#frag)";
  const msg = { role: "assistant" as const, text, reasoning: null, tool_calls: [], tool_call_id: null, images: [] };
  const { container } = render(<AssistantMessage msg={msg} />);
  expect([...container.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["#frag"]);
  expect(container).toHaveTextContent("a b c");
});
