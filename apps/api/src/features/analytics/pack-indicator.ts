// Author: Brijesh Dave <https://github.com/brijeshdave>
// How one card in the pack is made, whichever part of the app its figure comes from.
import type { PackIndicator } from "@reportly/shared";

/**
 * One card.
 *
 * `changePct` is null when the previous period was zero rather than infinity or a
 * flat 100%: "two issues, up from none" is a fact about a small number, and a
 * percentage would dress it as a trend. The card shows the two figures instead.
 */
export function indicator(
  key: string,
  label: string,
  value: number | null,
  previous: number | null,
  options: { unit?: string; higherIsBetter?: boolean; hint: string },
): PackIndicator {
  const changePct =
    value === null || previous === null || previous === 0
      ? null
      : Math.round(((value - previous) / previous) * 1000) / 10;
  return {
    key,
    label,
    value,
    unit: options.unit ?? "",
    previous,
    changePct,
    higherIsBetter: options.higherIsBetter ?? true,
    hint: options.hint,
  };
}

/** Minutes as hours to one decimal — management reads hours, the data stores minutes. */
export const asHours = (minutes: number): number => Math.round((minutes / 60) * 10) / 10;
