import { render, fireEvent } from "@testing-library/react";
import { PromptQueue } from "./PromptQueue";

const p = (id: string, text: string) => ({ id, text });

test("renders nothing at all when the queue is empty", () => {
  const { container } = render(
    <PromptQueue queue={[]} onRemove={() => {}} onClear={() => {}} />,
  );
  expect(container.firstChild).toBeNull();
});

test("lists queued prompts in run order with a count", () => {
  const { getByText, getByLabelText } = render(
    <PromptQueue queue={[p("a", "first"), p("b", "second")]} onRemove={() => {}} onClear={() => {}} />,
  );
  const strip = getByLabelText("queued prompts");
  expect(strip.textContent).toContain("queued: 2");
  const text = strip.textContent ?? "";
  expect(text.indexOf("first")).toBeLessThan(text.indexOf("second"));
  expect(getByText("first")).toBeTruthy();
});

test("removes a single entry by its position", () => {
  const onRemove = vi.fn();
  const { getByLabelText } = render(
    <PromptQueue queue={[p("a", "first"), p("b", "second")]} onRemove={onRemove} onClear={() => {}} />,
  );
  fireEvent.click(getByLabelText("remove queued prompt 2"));
  expect(onRemove).toHaveBeenCalledWith("b");
});

test("clear all empties the whole queue", () => {
  const onClear = vi.fn();
  const { getByText } = render(
    <PromptQueue queue={[p("a", "first")]} onRemove={() => {}} onClear={onClear} />,
  );
  fireEvent.click(getByText("clear all"));
  expect(onClear).toHaveBeenCalled();
});
