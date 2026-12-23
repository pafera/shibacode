// Extract the message from a rejected `invoke`. The host serializes a
// CommandError as { VariantName: "message" }; String(e) would give "[object Object]".
export function fmtInvokeError(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  if (e && typeof e === "object") {
    const values = Object.values(e);
    if (values.length === 1 && typeof values[0] === "string") return values[0];
    return JSON.stringify(e);
  }
  return String(e);
}
