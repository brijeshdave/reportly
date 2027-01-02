// Author: Brijesh Dave <https://github.com/brijeshdave>
// Applying a spreadsheet of links: all of it, or none of it with every reason why.
import {
  type AuthContext,
  type IspCredentials,
  type SaveIspLink,
  saveIspLinkSchema,
} from "@reportly/shared";

import { systemContext } from "@/core/daily-log.js";
import type { RowProblem } from "@/core/spreadsheet/index.js";
import { type LinkParseResult, type ParsedLinkRow, readDay } from "@/features/isp/import-parse.js";
import * as repo from "@/features/isp/repo.js";
import { reseal, retire } from "@/features/isp/service.js";

export interface ImportResult {
  created: number;
  updated: number;
  /** Rows naming another company, left for somebody working in that one. */
  skipped: number;
  problems: RowProblem[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function importLinks(
  ctx: AuthContext,
  companyId: string,
  companyName: string,
  { rows, problems }: LinkParseResult,
): Promise<ImportResult> {
  const mine = rows.filter((r) => !r.cells.company || same(r.cells.company, companyName));
  const skipped = rows.length - mine.length;
  const failed = [...problems];
  const sites = await repo.sitesOf(ctx, companyId);
  const existing = await repo.listLinks(ctx, companyId);
  // A number with nothing said about whose it is belongs to the only webhook, if there is one.
  const hooks = await repo.sharedWebhooks(companyId);
  const onlyHook = hooks.length === 1 ? hooks[0]!.id : null;
  const work: {
    line: number;
    id: string | null;
    values: repo.LinkValues;
    ended: boolean;
    newMonitor: boolean;
  }[] = [];

  for (const row of mine) {
    const say = (message: string) => failed.push({ line: row.line, message });
    const before = existing.find((l) => same(l.name, row.cells.name!)) ?? null;
    // A link at a site this person cannot see still owns its name.
    if (!before && (await repo.linkNamed(companyId, row.cells.name!))) {
      say(`"${row.cells.name}" belongs to a site you cannot see`);
      continue;
    }
    const { input, wrong } = toInput(row, before, sites, onlyHook);
    if (wrong.length > 0) {
      wrong.forEach(say);
      continue;
    }
    const parsed = saveIspLinkSchema.safeParse(input);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) say(`${issue.path.join(" ")}: ${issue.message}`);
      continue;
    }
    const { credentials, ...values } = parsed.data;
    work.push({
      line: row.line,
      id: before?.id ?? null,
      values: {
        ...values,
        credentialsSealed: reseal(before?.credentialsSealed ?? null, credentials),
      },
      ended: before?.status === "active" && values.status === "discontinued",
      newMonitor:
        values.monitorId !== null &&
        (values.monitorId !== before?.monitorId || before.status !== "active"),
    });
  }
  // Every site's, seen or not, as the shared webhook looks through them all.
  const changing = new Set(work.map((w) => w.id));
  const numbers = [
    ...(await repo.listLinks(systemContext(companyId), companyId)).filter(
      (l) => !changing.has(l.id),
    ),
    ...work.map((w) => w.values),
  ].filter((l) => l.status === "active");
  for (const { line, values, newMonitor } of work) {
    if (!newMonitor || !values.sharedWebhookId || values.status !== "active") continue;
    const same = numbers.filter(
      (l) => l.monitorId === values.monitorId && l.sharedWebhookId === values.sharedWebhookId,
    );
    if (same.length > 1) {
      failed.push({ line, message: `Another link has the MonitorID "${values.monitorId}"` });
    }
  }
  if (failed.length > 0) {
    failed.sort((a, b) => a.line - b.line);
    return { created: 0, updated: 0, skipped, problems: failed };
  }
  await repo.saveLinks(companyId, work);
  for (const { id, ended } of work) if (id && ended) await retire(companyId, id, ctx.userId);
  return {
    created: work.filter((w) => !w.id).length,
    updated: work.filter((w) => w.id).length,
    skipped,
    problems: [],
  };
}

/** One row over what is stored, with what is wrong with it in words. */
function toInput(
  { cells, details }: ParsedLinkRow,
  before: repo.LinkRow | null,
  sites: { id: string; name: string }[],
  onlyHook: string | null,
): { input: SaveIspLink | object; wrong: string[] } {
  const wrong: string[] = [];
  const oneOf = (label: string, text: string | undefined, allowed: string[]) => {
    if (text === undefined) return undefined;
    const word = text.toLowerCase();
    if (!allowed.includes(word)) wrong.push(`${label} must be ${allowed.join(" or ")}`);
    return word;
  };
  const number = (label: string, text: string | undefined) => {
    if (text === undefined) return undefined;
    const value = Number(text.replace(/[,%\s]/g, ""));
    if (Number.isNaN(value)) wrong.push(`${label} "${text}" is not a number`);
    return value;
  };
  let locationId = before?.locationId ?? null;
  if (cells.location) {
    const site = sites.find((s) => same(s.name, cells.location!));
    if (site) locationId = site.id;
    else {
      wrong.push(
        `No site is called "${cells.location}". Use one of: ${sites.map((s) => s.name).join(", ")}`,
      );
    }
  }
  let planExpiry = before?.planExpiry ?? null;
  if (cells.planExpiry) {
    planExpiry = readDay(cells.planExpiry);
    if (!planExpiry) wrong.push(`Plan Expiry "${cells.planExpiry}" is not a date`);
  }
  const secrets: Partial<IspCredentials> = {};
  for (const key of ["pppoeUser", "pppoePassword", "notes"] as const) {
    if (cells[key]) secrets[key] = cells[key];
  }
  return {
    wrong,
    input: {
      name: cells.name,
      locationId,
      status: oneOf("ISP Status", cells.status, ["active", "discontinued"]) ?? before?.status,
      provider: cells.provider ?? before?.provider ?? "",
      linkType: cells.linkType ?? before?.linkType,
      priority:
        oneOf("Priority", cells.priority, ["primary", "backup"]) ?? before?.priority ?? null,
      bandwidthMbps: number("Bandwidth", cells.bandwidthMbps) ?? before?.bandwidthMbps ?? null,
      connectionCode: cells.connectionCode ?? before?.connectionCode,
      serviceId: cells.serviceId ?? before?.serviceId,
      circuitId: cells.circuitId ?? before?.circuitId,
      accountId: cells.accountId ?? before?.accountId,
      planExpiry,
      slaPercent: number("SLA", cells.slaPercent) ?? before?.slaPercent ?? null,
      monthlyCost: number("Monthly Cost", cells.monthlyCost) ?? before?.monthlyCost ?? null,
      monitorId: cells.monitorId ?? before?.monitorId,
      sharedWebhookId: before?.sharedWebhookId ?? (cells.monitorId ? onlyHook : null),
      details: { ...before?.details, ...details },
      credentials: Object.keys(secrets).length > 0 ? secrets : undefined,
    },
  };
}
