// Author: Brijesh Dave <https://github.com/brijeshdave>
// Between an instant and the text a `datetime-local` box holds, in the reader's zone.

/** Now, or the given instant, as such a box wants it. */
export function toLocalInput(iso?: string | null): string {
  const at = iso ? new Date(iso) : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** Back again. Null when the box is empty or half filled. */
export function fromLocalInput(text: string): string | null {
  const at = new Date(text);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}
