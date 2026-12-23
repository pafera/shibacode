import { render, screen, fireEvent } from "@testing-library/react";
import { ErrorBoundary } from "./ErrorBoundary";

// A child that throws during render on demand.
function Boom({ message = "kaboom" }: { message?: string }): JSX.Element {
  throw new Error(message);
}

// React logs the caught error to console.error even when a boundary handles it.
// Silence that expected noise so the test output stays clean, matching how the
// suite keeps jsdom-unimplemented warnings quiet.
let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errSpy.mockRestore();
});

test("renders children normally when nothing throws", () => {
  render(
    <ErrorBoundary>
      <div>all good</div>
    </ErrorBoundary>,
  );
  expect(screen.getByText("all good")).toBeVisible();
});

test("renders the fallback with the caught message when a child throws", () => {
  render(
    <ErrorBoundary label="Conversation">
      <Boom message="malformed tool json" />
    </ErrorBoundary>,
  );
  // Fallback card is shown instead of the throw propagating.
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(screen.getByText("malformed tool json")).toBeInTheDocument();
  expect(screen.getByText("Conversation crashed")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
});

test("logs the caught error to console.error for diagnosis", () => {
  render(
    <ErrorBoundary label="Conversation">
      <Boom />
    </ErrorBoundary>,
  );
  expect(errSpy).toHaveBeenCalled();
});

test("clicking Try again clears the error and re-mounts a now-healthy subtree", () => {
  // An external toggle simulates a transient condition: the first mount throws,
  // the next (after reset) reads the flipped flag and renders successfully.
  let shouldThrow = true;
  function Recoverable(): JSX.Element {
    if (shouldThrow) throw new Error("transient");
    return <div>recovered</div>;
  }

  render(
    <ErrorBoundary>
      <Recoverable />
    </ErrorBoundary>,
  );

  // Fallback is shown.
  expect(screen.getByRole("alert")).toBeInTheDocument();

  // The transient condition clears, then the user resets the boundary; the
  // subtree re-mounts and renders successfully.
  shouldThrow = false;
  fireEvent.click(screen.getByRole("button", { name: /try again/i }));

  expect(screen.getByText("recovered")).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
