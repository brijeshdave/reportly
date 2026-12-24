// Author: Brijesh Dave <https://github.com/brijeshdave>
// Reading Snipe-IT. GET only: there is no function here that could change anything
// there, which is the promise the whole feature rests on.
import { ERROR_CODES, type SnipeOptions } from "@reportly/shared";
import { z } from "zod";

import { AppError } from "@/core/errors.js";

/** Snipe-IT's own ceiling per request, unless its operator raised it. */
const PAGE = 500;
/** Far beyond any register this is for, and a stop for a server that never ends. */
const MAX_ROWS = 50_000;
const TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 4;

/** One asset as the planner sees it: every mappable field, by key, decoded. */
export interface SnipeAsset {
  id: number;
  fields: Record<string, string>;
}

export interface SnipeAccess {
  baseUrl: string;
  token: string;
}

const named = z.object({ name: z.string().nullish() }).nullish();
const rowSchema = z.object({
  id: z.number().int(),
  name: z.string().nullish(),
  asset_tag: z.string().nullish(),
  serial: z.string().nullish(),
  model_number: z.string().nullish(),
  model: named,
  category: named,
  manufacturer: named,
  company: named,
  location: named,
  rtd_location: named,
  status_label: z
    .object({ name: z.string().nullish(), status_type: z.string().nullish() })
    .nullish(),
  // An empty set of fields arrives as `[]` rather than `{}` from some versions.
  custom_fields: z.unknown(),
});
const pageSchema = z.object({ total: z.number().int(), rows: z.array(z.unknown()) });
const customSchema = z.record(z.string(), z.object({ value: z.unknown() }));

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Snipe-IT HTML-escapes the text it sends, so "R & D" arrives as "R &amp; D". */
export function decodeText(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value)
    .replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]+));/gi, (whole, dec, hex, word) => {
      if (word) return ENTITIES[(word as string).toLowerCase()] ?? whole;
      const code = dec ? Number(dec) : parseInt(hex as string, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .trim();
}

export function toAsset(input: unknown): SnipeAsset | null {
  const parsed = rowSchema.safeParse(input);
  if (!parsed.success) return null;
  const row = parsed.data;
  const fields: Record<string, string> = {
    name: decodeText(row.name),
    asset_tag: decodeText(row.asset_tag),
    serial: decodeText(row.serial),
    model_number: decodeText(row.model_number),
    model: decodeText(row.model?.name),
    category: decodeText(row.category?.name),
    manufacturer: decodeText(row.manufacturer?.name),
    company: decodeText(row.company?.name),
    location: decodeText(row.location?.name),
    rtd_location: decodeText(row.rtd_location?.name),
    status_label: decodeText(row.status_label?.name),
    status_type: decodeText(row.status_label?.status_type),
  };
  const custom = customSchema.safeParse(row.custom_fields);
  if (custom.success) {
    for (const [name, field] of Object.entries(custom.data)) {
      fields[`custom:${decodeText(name)}`] = decodeText(field.value);
    }
  }
  return { id: row.id, fields };
}

const failed = (message: string) => new AppError(502, ERROR_CODES.INTERNAL_ERROR, message);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function get(access: SnipeAccess, path: string, query: Record<string, string>) {
  const url = new URL(`${access.baseUrl.replace(/\/+$/, "")}/api/v1/${path}`);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);

  for (let attempt = 1; ; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { accept: "application/json", authorization: `Bearer ${access.token}` },
        // A redirect would carry the token to wherever it points.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw failed(
        "Could not reach Snipe-IT. Check the address, and that this server can open it.",
      );
    }
    if (response.status === 429 && attempt < MAX_ATTEMPTS) {
      const asked = Number(response.headers.get("retry-after"));
      await wait(Math.min(Number.isFinite(asked) && asked > 0 ? asked : 2 ** attempt, 60) * 1000);
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      throw failed("Snipe-IT refused the API token. Create a new one there and save it here.");
    }
    // Never the body: it is another system's page, and it goes on a screen and in a log.
    if (!response.ok) throw failed(`Snipe-IT answered with an error (${response.status}).`);
    try {
      return pageSchema.parse(await response.json());
    } catch {
      throw failed("That address did not answer like Snipe-IT's API.");
    }
  }
}

async function all(access: SnipeAccess, path: string, query: Record<string, string> = {}) {
  const rows: unknown[] = [];
  for (;;) {
    const page = await get(access, path, {
      ...query,
      limit: String(PAGE),
      offset: String(rows.length),
    });
    rows.push(...page.rows);
    if (rows.length >= page.total) return rows;
    // A short read must fail. Going on would report everything after it as gone.
    if (page.rows.length === 0) throw failed("Snipe-IT stopped before sending every record.");
    if (rows.length > MAX_ROWS) throw failed(`Snipe-IT has more than ${MAX_ROWS} records.`);
  }
}

export async function fetchAssets(access: SnipeAccess): Promise<SnipeAsset[]> {
  // By id, so an asset edited mid-read cannot move between pages.
  const rows = await all(access, "hardware", { sort: "id", order: "asc" });
  const assets = new Map<number, SnipeAsset>();
  for (const row of rows) {
    const asset = toAsset(row);
    if (!asset) throw failed("Snipe-IT sent an asset this version of Reportly cannot read.");
    assets.set(asset.id, asset);
  }
  return [...assets.values()];
}

const categorySchema = z.object({
  name: z.unknown(),
  category_type: z.string().nullish(),
  assets_count: z.number().int().nullish(),
});

/** Snipe-IT keeps licences, accessories and the like in the same list. Those never sync. */
async function assetCategories(access: SnipeAccess): Promise<SnipeOptions["categories"]> {
  const found = new Map<string, number | null>();
  for (const row of await all(access, "categories")) {
    const category = categorySchema.safeParse(row);
    if (!category.success) continue;
    const { category_type: type, assets_count: assets } = category.data;
    const name = decodeText(category.data.name);
    if (!name || (type && type.toLowerCase() !== "asset")) continue;
    // Names can repeat there, and a sync goes by the name.
    found.set(name, assets == null ? (found.get(name) ?? null) : (found.get(name) ?? 0) + assets);
  }
  return [...found]
    .map(([name, assets]) => ({ name, assets }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function fetchOptions(access: SnipeAccess): Promise<SnipeOptions> {
  const names = async (path: string) => {
    const rows = await all(access, path);
    const found = rows.map((row) => decodeText((row as { name?: unknown }).name)).filter(Boolean);
    return [...new Set(found)].sort((a, b) => a.localeCompare(b));
  };
  return {
    customFields: await names("fields"),
    companies: await names("companies"),
    categories: await assetCategories(access),
  };
}
