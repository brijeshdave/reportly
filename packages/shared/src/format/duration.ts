// Author: Brijesh Dave <https://github.com/brijeshdave>
// Lengths of time as people read them.

/**
 * A duration in minutes as "2h 15m" / "45m" / "3d 4h". Kept here, not in the web
 * app, because the xlsx and html exports the API generates must read identically to
 * the on-screen table — one formatter, one truth.
 */
export function formatDurationMinutes(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) return "—";
  const total = Math.round(minutes);
  const days = Math.floor(total / (60 * 24));
  const hours = Math.floor((total % (60 * 24)) / 60);
  const mins = total % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  // Show minutes only when they are the finest unit present, or nothing else is.
  if (mins > 0 && days === 0) parts.push(`${mins}m`);
  return parts.length > 0 ? parts.join(" ") : `${total}m`;
}
