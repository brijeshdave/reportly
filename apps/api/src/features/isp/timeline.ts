// Author: Brijesh Dave <https://github.com/brijeshdave>
// Turning a list of "it is up", "it is down" into outages and day totals. Pure, so the
// webhook, the nightly summary and the reports cannot each have their own idea of it.
import type { IspState } from "@reportly/shared";

export interface StatePoint {
  state: IspState;
  at: Date;
}

/** A length of time in one state. `began` is false where it carried in from before. */
export interface Stretch {
  state: IspState;
  from: number;
  to: number;
  began: boolean;
}

/**
 * The states across a window, end to end with no gaps.
 *
 * `points` are oldest first and include the last one before the window, if there is
 * one. Before the very first, nothing is known.
 */
export function stretches(points: readonly StatePoint[], from: Date, to: Date): Stretch[] {
  const end = to.getTime();
  const result: Stretch[] = [];
  let state: IspState = "unknown";
  let since = from.getTime();
  let began = false;
  for (const point of points) {
    const at = point.at.getTime();
    if (at >= end) break;
    if (point.state === state) continue;
    if (at > since) result.push({ state, from: since, to: at, began });
    if (at >= since) {
      since = at;
      began = true;
    }
    // A change before the window only says how it opened.
    if (at < from.getTime()) began = false;
    state = point.state;
  }
  if (end > since) result.push({ state, from: since, to: end, began });
  return result;
}

export interface Totals {
  upSeconds: number;
  downSeconds: number;
  unknownSeconds: number;
  /** Outages that began in the window, so one across midnight is counted once. */
  outages: number;
  longestSeconds: number;
}

export function totalsOf(list: readonly Stretch[]): Totals {
  const seconds = (s: Stretch) => Math.round((s.to - s.from) / 1000);
  const sum = (state: IspState) =>
    list.filter((s) => s.state === state).reduce((total, s) => total + seconds(s), 0);
  const down = list.filter((s) => s.state === "down");
  return {
    upSeconds: sum("up"),
    downSeconds: sum("down"),
    unknownSeconds: sum("unknown"),
    outages: down.filter((s) => s.began).length,
    longestSeconds: down.reduce((most, s) => Math.max(most, seconds(s)), 0),
  };
}

export interface OutageSpan {
  startedAt: Date;
  endedAt: Date | null;
}

/** The outages in a run of points. The last is open if nothing has come back since. */
export function outageSpans(points: readonly StatePoint[]): OutageSpan[] {
  const spans: OutageSpan[] = [];
  let open: OutageSpan | null = null;
  for (const { state, at } of points) {
    if (state === "down") {
      if (!open) {
        open = { startedAt: at, endedAt: null };
        spans.push(open);
      }
    } else if (open) {
      open.endedAt = at;
      open = null;
    }
  }
  return spans;
}

/**
 * A site from its links: up while any of them is, down only when every link that is
 * being watched is down.
 */
export function siteStretches(links: readonly Stretch[][]): Stretch[] {
  const edges = [...new Set(links.flat().flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b);
  const result: Stretch[] = [];
  for (let i = 0; i + 1 < edges.length; i += 1) {
    const from = edges[i]!;
    const to = edges[i + 1]!;
    const states = links.map(
      (list) => list.find((s) => s.from <= from && s.to >= to)?.state ?? "unknown",
    );
    const state: IspState = states.includes("up")
      ? "up"
      : states.includes("down")
        ? "down"
        : "unknown";
    const last = result.at(-1);
    if (last?.state === state) last.to = to;
    else result.push({ state, from, to, began: i > 0 });
  }
  return result;
}
