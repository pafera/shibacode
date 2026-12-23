import { describe, it, expect } from "vitest";
import { fmtInvokeError } from "./invokeError";

describe("fmtInvokeError", () => {
  it("returns a string error unchanged", () => {
    expect(fmtInvokeError("connection refused")).toBe("connection refused");
  });

  it("returns the message of an Error instance", () => {
    expect(fmtInvokeError(new Error("boom"))).toBe("boom");
  });

  it("extracts the single string value of a single-key Tauri object", () => {
    expect(fmtInvokeError({ ApiKeyRequired: "auth-required" })).toBe(
      "auth-required",
    );
  });

  it("JSON-stringifies a multi-key object", () => {
    const obj = { a: 1, b: 2 };
    expect(fmtInvokeError(obj)).toBe(JSON.stringify(obj));
  });

  it("stringifies non-object primitives", () => {
    expect(fmtInvokeError(42)).toBe("42");
    expect(fmtInvokeError(undefined)).toBe("undefined");
  });

  it("stringifies null", () => {
    expect(fmtInvokeError(null)).toBe("null");
  });
});
