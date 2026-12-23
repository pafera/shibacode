/**
 * The panel's one rule for showing a cost: whole cents when the row was billed
 * in dollars, the backend's own label when it was not — an unpriced route
 * reports the units it bills in (`CostInfo::unpriced`), never a `$0.00` that
 * would read as free.
 */
export function costText(cents: number, label: string): string {
  return cents > 0 ? `$${(cents / 100).toFixed(2)}` : label;
}
