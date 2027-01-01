// Author: Brijesh Dave <https://github.com/brijeshdave>
// The lifecycle: register a part, put it on a printer, take it off again.
//
//   ready ──deploy──▶ installed ──return──▶ needs_service ──service/restock──▶ ready
//     │                                            │
//     └──────────────── scrap ─────────────────────┴──▶ scrapped
//
// Every transition is guarded here rather than trusted to the screen. A part on
// two printers at once, or installed straight out of the workshop without being
// serviced, are states nothing downstream could make sense of — the placement
// history would stop being a history.
import type { SQL } from "drizzle-orm";

import {
  ERROR_CODES,
  type AuthContext,
  toPaginatedResult,
  type CreatePart,
  type CorrectTour,
  type DeployPart,
  type MeterReading,
  type RecordMeterReading,
  type Part,
  type PaginatedResult,
  type PartEvent,
  type PartStatus,
  type Placement,
  type ResolvedListQuery,
  type PlacementOutcome,
  type ReturnPart,
  type UpdatePart,
} from "@reportly/shared";

import { isFeatureOn } from "@/core/settings/features.js";
import {
  COUNTER_LOCKED,
  assertMayReset,
  counterRights,
  dayToFill,
  isToday,
} from "@/core/counter.js";
import { AppError } from "@/core/errors.js";
import { devices as devicesTable, parts as partsTable } from "@/core/db/schema.js";
import { mayUseLocation, withLocationsNullable } from "@/core/db/scoped.js";
import { serviceHistory } from "@/features/parts/service-service.js";
import { compatibilityFor } from "@/features/parts/catalogue-repo.js";
import * as meterRepo from "@/features/parts/meter-repo.js";
import * as repo from "@/features/parts/parts-repo.js";
import { reverseIfFailedInWindow } from "@/features/parts/service-service.js";

const iso = (d: Date) => d.toISOString();

function toPart(row: repo.PartRow, device: repo.PlacementRow | null): Part {
  return {
    id: row.id,
    identifier: row.identifier,
    partModelId: row.partModelId,
    partModelName: row.partModelName,
    status: row.status as PartStatus,
    cycleCount: row.cycleCount,
    // Advisory only. The maker's figure is an opinion and the technician holding
    // the part has better information, so this flags and never blocks.
    overCycleLimit: row.cycleLimit !== null && row.cycleCount >= row.cycleLimit,
    locationId: row.locationId,
    locationName: row.locationName,
    deviceId: device?.deviceId ?? null,
    deviceName: device?.deviceName ?? null,
    notes: row.notes,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function toPlacement(row: repo.PlacementRow): Placement {
  return {
    id: row.id,
    partId: row.partId,
    deviceId: row.deviceId,
    deviceName: row.deviceName,
    installedAt: iso(row.installedAt),
    installedByName: row.installedByName,
    removedAt: row.removedAt ? iso(row.removedAt) : null,
    removedByName: row.removedByName,
    outcome: (row.outcome as PlacementOutcome | null) ?? null,
    note: row.note,
    meterStart: row.meterStart,
    meterEnd: row.meterEnd,
    pagesPrinted: row.pagesPrinted,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

/**
 * The caller's sites, as a condition on the cartridge's own location.
 *
 * **Nullable**, and that matters: every cartridge registered before this existed
 * has no location, and an `inArray`-only condition would empty the register for
 * everybody at a stroke. An unplaced cartridge is visible to all, exactly as an
 * unplaced asset or device is.
 */
function partScope(ctx: AuthContext): SQL | undefined {
  return withLocationsNullable(ctx, partsTable.locationId);
}

async function requirePart(id: string, companyId: string, ctx: AuthContext): Promise<repo.PartRow> {
  // Scoped in the lookup rather than checked after: a cartridge at another plant
  // answers "not found", which is what the register says about it too.
  const row = await repo.getPart(id, companyId, partScope(ctx));
  if (!row) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Part not found");
  return row;
}

/**
 * Refuse a write that would place a cartridge at a site the caller cannot reach.
 *
 * Reading out of scope is a filtered list; *writing* into one is putting a record
 * where you cannot look, so it is refused rather than quietly dropped.
 */
function assertMayPlace(ctx: AuthContext, locationId: string | null | undefined): void {
  if (locationId === undefined) return;
  if (mayUseLocation(ctx, locationId)) return;
  throw new AppError(403, ERROR_CODES.FORBIDDEN, "That site is not one of yours");
}

/** A part with where it is now — the open placement, when it is installed. */
async function withDevice(row: repo.PartRow, companyId: string): Promise<Part> {
  const open = row.status === "installed" ? await repo.openPlacement(row.id, companyId) : null;
  return toPart(row, open);
}

export async function listParts(
  companyId: string,
  query: ResolvedListQuery,
  ctx: AuthContext,
): Promise<PaginatedResult<Part>> {
  const { rows, total } = await repo.listParts(companyId, query, partScope(ctx));
  const withDevices = await Promise.all(rows.map((row) => withDevice(row, companyId)));
  return toPaginatedResult(withDevices, total, query);
}

export async function getPart(id: string, companyId: string, ctx: AuthContext): Promise<Part> {
  return withDevice(await requirePart(id, companyId, ctx), companyId);
}

export async function createPart(
  companyId: string,
  input: CreatePart,
  ctx: AuthContext,
): Promise<Part> {
  // Registering a cartridge into a plant you cannot reach would make it invisible
  // to you the moment it was saved.
  assertMayPlace(ctx, input.locationId ?? null);
  const id = await repo.insertPart(companyId, {
    identifier: input.identifier,
    partModelId: input.partModelId,
    // A new cartridge from the supplier is usable; one collected for refilling is
    // not, and the caller is the only one who knows which.
    status: input.status,
    locationId: input.locationId ?? null,
    notes: input.notes ?? null,
  });
  return getPart(id, companyId, ctx);
}

export async function updatePart(
  id: string,
  companyId: string,
  input: UpdatePart,
  ctx: AuthContext,
): Promise<Part> {
  const row = await requirePart(id, companyId, ctx);
  assertMayPlace(ctx, input.locationId);
  if (row.status === "scrapped") {
    throw new AppError(409, ERROR_CODES.CONFLICT, "This part is scrapped and cannot be edited");
  }
  await repo.updatePart(id, companyId, {
    ...(input.identifier !== undefined ? { identifier: input.identifier } : {}),
    ...(input.notes !== undefined ? { notes: input.notes ?? null } : {}),
    // The site is which plant's stock this cartridge is, not where the object is
    // standing this week — the placement answers that, and the two never
    // contradict each other. So it stays editable while the cartridge is installed:
    // treating them as one field meant setting a site cleared the placement, and
    // installing cleared the site, so neither could be corrected once the other
    // was set.
    ...(input.locationId !== undefined ? { locationId: input.locationId ?? null } : {}),
  });
  return getPart(id, companyId, ctx);
}

/* -------------------------------- lifecycle -------------------------------- */

/**
 * Put a part on a printer.
 *
 * Only a **ready** part: one that needs service is empty or faulty, and putting
 * it in a machine is the mistake this state exists to prevent. That distinction
 * used to be invisible — "in stock" covered both, and both installed happily.
 */
/**
 * The printer, scoped to what the caller may reach.
 *
 * Same scoping as installing into it: a counter is a fact about a machine at a
 * plant, and somebody who cannot see the machine has no business reading or
 * writing its total.
 */
async function requireDevice(
  deviceId: string,
  companyId: string,
  ctx: AuthContext,
): Promise<{ id: string; name: string }> {
  const device = await repo.deviceTypeOf(
    deviceId,
    companyId,
    withLocationsNullable(ctx, devicesTable.locationId),
  );
  if (!device) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Device not found");
  return device;
}

/**
 * Correct the readings on a tour that is already over.
 *
 * The register on a live install carried sixteen closed tours whose numbers could
 * not be right — negatives where a printer had been swapped, one claiming
 * fifty-two thousand pages in two days, several at nought. They were entered
 * before anything checked them, and nothing after the fact can tell which digit
 * was wrong. So this allows clearing as readily as editing: "not known" is an
 * honest answer and a guess is not.
 *
 * The reading the tour recorded moves with it. Leaving the series behind would
 * put the two page-count reports — one built on tours, one on the series — into
 * quiet disagreement, and they are meant to agree by construction.
 */
export async function correctTour(
  partId: string,
  tourId: string,
  companyId: string,
  ctx: AuthContext,
  input: CorrectTour,
): Promise<Placement[]> {
  await requirePart(partId, companyId, ctx);
  const tour = await repo.placementById(tourId, companyId);
  if (!tour || tour.partId !== partId) {
    throw new AppError(404, ERROR_CODES.NOT_FOUND, "That tour is not on this cartridge");
  }
  // An open tour's end has not happened yet, and its start is what the next
  // reading is checked against — correcting either behind the register's back is
  // a different and more dangerous act than repairing finished history.
  if (!tour.removedAt) {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      "This cartridge is still in the printer. Book it in, and the readings are asked for then.",
    );
  }

  await assertCountersOpen(tourId, companyId, ctx, input);
  await repo.correctPlacement(tourId, companyId, input);
  if (input.meterStart !== undefined) {
    await meterRepo.correctReadingFor(tourId, "start", input.meterStart, ctx.userId);
  }
  if (input.meterEnd !== undefined) {
    await meterRepo.correctReadingFor(tourId, "end", input.meterEnd, ctx.userId);
  }
  return partHistory(partId, companyId, ctx);
}

/**
 * A tour's number may be the printer's entry on the daily log as well, and is then no
 * easier to change from here than from there.
 */
async function assertCountersOpen(
  tourId: string,
  companyId: string,
  ctx: AuthContext,
  input: CorrectTour,
): Promise<void> {
  if (!(await isFeatureOn("printLog", companyId))) return;
  const { mayChange } = await counterRights(ctx, companyId);
  for (const [end, field] of [
    ["start", "meterStart"],
    ["end", "meterEnd"],
  ] as const) {
    const pages = input[field];
    if (pages === undefined || pages === null) continue;
    const entry = await meterRepo.dayEntryBehind(tourId, end);
    if (!entry || entry.pages === pages || mayChange(entry)) continue;
    throw new AppError(403, ERROR_CODES.FORBIDDEN, COUNTER_LOCKED, undefined, {
      [field]: COUNTER_LOCKED,
    });
  }
}

/** A printer's counter: the last reading and the series behind it. */
export async function deviceMeter(
  deviceId: string,
  companyId: string,
  ctx: AuthContext,
): Promise<{ last: MeterReading | null; today: MeterReading | null; readings: MeterReading[] }> {
  await requireDevice(deviceId, companyId, ctx);
  const readings = await meterRepo.readingsFor(deviceId, companyId);
  const newest = readings.at(-1);
  return {
    readings: readings.map(serializeReading),
    // Read already today, so nobody need read it again.
    today: newest && (await isToday(companyId, newest.readAt)) ? serializeReading(newest) : null,
    // The newest, which is what an install is offered — by when it was read, not
    // by which number is biggest: a reset reads lower and is still the latest.
    last: readings.length > 0 ? serializeReading(readings[readings.length - 1]!) : null,
  };
}

/** Record a reading taken on a round rather than at a swap. */
export async function recordMeterReading(
  deviceId: string,
  companyId: string,
  ctx: AuthContext,
  input: RecordMeterReading,
): Promise<MeterReading> {
  const device = await requireDevice(deviceId, companyId, ctx);
  const { reset } = await checkMeter(
    deviceId,
    companyId,
    input.pages,
    input.meterReset,
    device.name,
    ctx,
  );
  const now = !input.readAt || (await isToday(companyId, new Date(input.readAt)));

  const id = await meterRepo.recordReading({
    companyId,
    deviceId,
    pages: input.pages,
    source: reset ? "reset" : "manual",
    readBy: ctx.userId,
    logDay: now ? await dayToFill(companyId, deviceId) : null,
    note: input.note ?? (reset ? RESET_NOTE : null),
    ...(input.readAt ? { readAt: new Date(input.readAt) } : {}),
  });

  const readings = await meterRepo.readingsFor(deviceId, companyId);
  return serializeReading(readings.find((r) => r.id === id)!);
}

function serializeReading(row: meterRepo.MeterReading): MeterReading {
  return {
    id: row.id,
    deviceId: row.deviceId,
    pages: row.pages,
    readAt: row.readAt.toISOString(),
    source: row.source,
    setFrom: row.setFrom,
    placementId: row.placementId,
    note: row.note,
    readBy: row.readBy,
    readByName: row.readByName,
    correctedByName: row.correctedByName,
    correctedAt: row.correctedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: (row.correctedAt ?? row.createdAt).toISOString(),
  };
}

const RESET_NOTE = "Counter reset or printer replaced";

/**
 * The reading behind one end of a tour: the one already taken today if it says the same
 * number, or a new one. Somebody who has just read the printer does not do it twice.
 */
async function readForTour(
  companyId: string,
  deviceId: string,
  placementId: string,
  end: "start" | "end",
  pages: number,
  reset: boolean,
  userId: string,
): Promise<void> {
  const last = await meterRepo.lastReading(deviceId, companyId);
  const same = last?.pages === pages && (await isToday(companyId, last.readAt));
  const readingId = same
    ? last.id
    : await meterRepo.recordReading({
        companyId,
        deviceId,
        pages,
        source: reset ? "reset" : end === "start" ? "install" : "removal",
        placementId,
        readBy: userId,
        logDay: await dayToFill(companyId, deviceId),
        ...(reset ? { note: RESET_NOTE } : {}),
      });
  await meterRepo.linkReading(placementId, end, readingId);
}

/**
 * Refuse a reading that is below the printer's last one, unless the counter is
 * declared reset.
 *
 * A counter only goes up. When one appears to go down it is either a replaced or
 * reset machine — which is a fact worth recording — or somebody has read the
 * wrong number, which is what filled a live install with tours claiming negative
 * pages and one claiming fifty-two thousand in two days. The form prefills the
 * last reading, so saying yes to the prefilled number is the easy path and this
 * only fires when somebody has typed something else.
 *
 * Returns the reading to record, and whether it breaks the series.
 */
async function checkMeter(
  deviceId: string,
  companyId: string,
  pages: number | null | undefined,
  declaredReset: boolean | undefined,
  deviceName: string,
  ctx: AuthContext,
  field: "pages" | "meterStart" | "meterEnd" = "pages",
): Promise<{ reset: boolean }> {
  if (pages === null || pages === undefined) return { reset: false };
  const last = await meterRepo.lastReading(deviceId, companyId);
  if (!last || pages >= last.pages) return { reset: false };
  if (declaredReset) {
    assertMayReset(ctx, field);
    return { reset: true };
  }

  throw new AppError(
    400,
    ERROR_CODES.VALIDATION_ERROR,
    `${deviceName} last read ${last.pages.toLocaleString()} pages, and a counter does not go down. ` +
      "If it was replaced or its total was cleared, say so and this reading starts a new series.",
    undefined,
    { [field]: `Lower than this printer's last reading of ${last.pages.toLocaleString()}.` },
  );
}

export async function deployPart(
  id: string,
  companyId: string,
  userId: string,
  input: DeployPart,
  ctx: AuthContext,
): Promise<Part> {
  const part = await requirePart(id, companyId, ctx);
  if (part.status !== "ready") {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      part.status === "installed"
        ? "That part is already installed somewhere. Book it back in first."
        : part.status === "needs_service"
          ? "That part needs a refill or a repair before it can go out."
          : "A scrapped part cannot be installed.",
    );
  }

  // Scoped: installing into a printer at a plant the caller cannot reach would put
  // the cartridge somewhere they can no longer see, and nobody would book it back.
  const device = await repo.deviceTypeOf(
    input.deviceId,
    companyId,
    withLocationsNullable(ctx, devicesTable.locationId),
  );
  if (!device) throw new AppError(404, ERROR_CODES.NOT_FOUND, "Device not found");

  // The picker not offering it is not enough — the id can still be sent. A 400
  // rather than a 404 because the caller may see both the cartridge and the
  // machine perfectly well; what they may not do is put one in the other.
  if (part.locationId && device.locationId !== part.locationId) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `${part.identifier} belongs to another site, so it cannot go into ${device.name}. Move it to this site first.`,
      { partId: part.id, deviceId: device.id },
    );
  }

  // A machine holds one cartridge of a given kind at a time. Reported from
  // production: "it allows to install more than one cartridges to same printer
  // which is not possible in real." Scoped to the model rather than the machine so
  // One cartridge at a time, whatever model it is. This was scoped by model so a
  // colour set could share a machine, which on a mono fleet quietly allowed a
  // second cartridge to be installed on top of the first.
  const occupant = await repo.occupantOf(input.deviceId);
  if (occupant) {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      `${device.name} already has ${occupant.identifier} in it. Book that one back in first.`,
      { deviceId: device.id, occupiedBy: occupant.id },
    );
  }

  const fits = await compatibilityFor(part.partModelId);
  if (!device.typeId || !fits.includes(device.typeId)) {
    throw new AppError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `${part.partModelName} does not fit ${device.name}.`,
      { partModelId: part.partModelId, deviceId: device.id },
    );
  }

  const { reset } = await checkMeter(
    input.deviceId,
    companyId,
    input.meterStart,
    input.meterReset,
    device.name,
    ctx,
    "meterStart",
  );

  const placementId = await repo.insertPlacement(companyId, {
    partId: id,
    deviceId: input.deviceId,
    installedBy: userId,
    note: input.note ?? null,
    // The counter as it reads now. Half of a page count: on its own it says
    // nothing, and it is recorded here because this is the only moment anybody
    // is standing in front of the machine with the part in their hand.
    meterStart: input.meterStart ?? null,
  });

  // The same number, kept as the printer's own fact too. The column above is what
  // this tour's arithmetic reads; this is what the next install is offered and
  // what the printer's own output is counted from.
  if (input.meterStart !== undefined && input.meterStart !== null) {
    await readForTour(
      companyId,
      input.deviceId,
      placementId,
      "start",
      input.meterStart,
      reset,
      userId,
    );
  }
  // The site is left exactly as it was. It says which plant's stock this is, which
  // fitting it into one of that plant's printers does not change — and clearing it
  // made every installed cartridge unplaced, which is to say visible to every site
  // in the company.
  //
  // The one exception fills a blank rather than overwriting an answer: stock that
  // never had a site takes the site of the machine it goes into, since that is
  // demonstrably whose it is now.
  await repo.updatePart(id, companyId, {
    status: "installed",
    ...(part.locationId ? {} : { locationId: device.locationId }),
  });
  return getPart(id, companyId, ctx);
}

/**
 * Take it off again.
 *
 * `outcome` is the caller's decision, not an inference: `faulty` is what will
 * reverse the points for the service that preceded it, and that has to be
 * somebody saying so rather than something read out of a note.
 *
 * Returns the part, and separately what the return did to the points — the
 * caller needs that to say so and to notify, and the part itself cannot carry it.
 */
export async function returnPart(
  id: string,
  companyId: string,
  userId: string,
  input: ReturnPart,
  ctx: AuthContext,
): Promise<{ part: Part; reversal: { reversed: boolean; serviceEventId?: string } }> {
  const part = await requirePart(id, companyId, ctx);
  if (part.status !== "installed") {
    throw new AppError(409, ERROR_CODES.CONFLICT, "That part is not installed anywhere");
  }

  const open = await repo.openPlacement(id, companyId);
  if (!open) {
    // The status says installed and no open tour exists. Refusing beats inventing
    // a placement to close, which would put a fiction in the history.
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      "This part has no open placement to close. Its record needs correcting.",
    );
  }

  // Checked against the printer's series, not against this tour's own start: a
  // reading taken on the way out is the machine's current total, and the machine
  // may have been read since this cartridge went in.
  const { reset: endReset } = await checkMeter(
    open.deviceId,
    companyId,
    input.meterEnd,
    input.meterReset,
    "This printer",
    ctx,
    "meterEnd",
  );

  await repo.closePlacement(open.id, companyId, {
    removedBy: userId,
    outcome: input.outcome,
    note: input.note ?? null,
    ...(input.meterEnd !== undefined ? { meterEnd: input.meterEnd } : {}),
    ...(input.pagesPrinted !== undefined ? { pagesPrinted: input.pagesPrinted } : {}),
  });

  if (input.meterEnd !== undefined && input.meterEnd !== null) {
    await readForTour(companyId, open.deviceId, open.id, "end", input.meterEnd, endReset, userId);
  }
  // Whatever the outcome, it came out of a machine: it is empty or it is faulty,
  // and either way it does not go straight back. `restockPart` is the way round
  // that for one which genuinely needs nothing.
  await repo.updatePart(id, companyId, { status: "needs_service" });

  // The points consequence, after the return has landed. Deliberately in this
  // order and deliberately unable to throw: a technician booking a faulty part
  // back in must succeed whatever the ledger decides, or the register starts
  // disagreeing with the shelf over an accounting detail.
  const reversal = await reverseIfFailedInWindow(
    { id, identifier: part.identifier },
    companyId,
    userId,
    { installedAt: open.installedAt, removedAt: new Date(), outcome: input.outcome },
  );

  return { part: await getPart(id, companyId, ctx), reversal };
}

/**
 * Back on the shelf without a service.
 *
 * A part that came off working — a printer retired, a wrong fit spotted early —
 * has nothing to refill. Forcing a fake service event to move it would put points
 * in the ledger for work nobody did.
 */
export async function restockPart(
  id: string,
  companyId: string,
  ctx: AuthContext,
  locationId?: string | null,
): Promise<Part> {
  // Booking a cartridge back onto a shelf is placing it: the same rule as
  // registering one there.
  assertMayPlace(ctx, locationId ?? null);
  const part = await requirePart(id, companyId, ctx);
  if (part.status !== "needs_service") {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      part.status === "ready"
        ? "That part is already ready to go out."
        : "Only a part awaiting service can be marked ready without one.",
    );
  }
  await repo.updatePart(id, companyId, {
    status: "ready",
    ...(locationId !== undefined ? { locationId: locationId ?? null } : {}),
  });
  return getPart(id, companyId, ctx);
}

/**
 * Retire it for good.
 *
 * Never from `installed`: a part inside a machine is still inside it, and marking
 * it scrapped would leave an open placement pointing at a device that thinks it
 * has a working part. Book it back in first.
 */
export async function scrapPart(id: string, companyId: string, ctx: AuthContext): Promise<Part> {
  const part = await requirePart(id, companyId, ctx);
  if (part.status === "installed") {
    throw new AppError(
      409,
      ERROR_CODES.CONFLICT,
      "Book the part back in before scrapping it — it is still in a machine.",
    );
  }
  if (part.status === "scrapped") return getPart(id, companyId, ctx);

  // Scrapped stock still belonged to a plant, and that is who should still be able
  // to find it in the register. Clearing the site would make it unplaced, which
  // means visible to everybody.
  await repo.updatePart(id, companyId, { status: "scrapped" });
  return getPart(id, companyId, ctx);
}

/**
 * The machines this part could go into.
 *
 * Compatibility is the model's, so this is the same question `deployPart` asks
 * when it refuses — asked before the choice rather than after it.
 */
export async function fittingDevices(
  id: string,
  companyId: string,
  ctx: AuthContext,
): Promise<{ id: string; name: string; typeName: string | null; occupiedBy: string | null }[]> {
  const part = await requirePart(id, companyId, ctx);
  return repo.devicesFittingModel(
    part.partModelId,
    companyId,
    withLocationsNullable(ctx, devicesTable.locationId),
    // Its own plant's machines only — "it should be installed on devices at that
    // locations only". Stock that has no site yet may still go anywhere the caller
    // reaches, and takes the site of the machine it goes into.
    part.locationId,
  );
}

/**
 * Everything that has happened to this part, newest first.
 *
 * Merged from the two histories rather than stored as a third: a placement and a
 * service event are the facts, and a timeline is a way of reading them. Keeping a
 * separate event log would be a second copy to drift.
 *
 * A placement yields two events — it went in, and later it came out — because
 * those happened weeks apart and reading them as one row is what made the
 * separate lists hard to follow.
 */
export async function partTimeline(
  id: string,
  companyId: string,
  ctx: AuthContext,
): Promise<PartEvent[]> {
  const part = await requirePart(id, companyId, ctx);
  const [tours, services] = await Promise.all([
    repo.placementsFor(id, companyId),
    serviceHistory(id, companyId),
  ]);

  const events: PartEvent[] = [
    {
      id: `registered:${part.id}`,
      at: iso(part.createdAt),
      kind: "registered",
      // Nothing records who registered a part; inventing an actor from the audit
      // trail would be a different fact wearing this one's name.
      actorName: null,
      deviceName: null,
      serviceKindName: null,
      outcome: null,
      points: null,
      pointsReversedAt: null,
      placementId: null,
      meterStart: null,
      meterEnd: null,
      pagesPrinted: null,
      consumptions: [],
      note: null,
    },
  ];

  for (const tour of tours) {
    events.push({
      id: `installed:${tour.id}`,
      at: iso(tour.installedAt),
      kind: "installed",
      actorName: tour.installedByName,
      deviceName: tour.deviceName,
      serviceKindName: null,
      outcome: null,
      points: null,
      pointsReversedAt: null,
      placementId: tour.id,
      meterStart: tour.meterStart,
      meterEnd: null,
      pagesPrinted: null,
      consumptions: [],
      note: tour.note,
    });
    if (!tour.removedAt) continue;
    events.push({
      id: `removed:${tour.id}`,
      at: iso(tour.removedAt),
      kind: "removed",
      actorName: tour.removedByName,
      deviceName: tour.deviceName,
      serviceKindName: null,
      outcome: (tour.outcome as PlacementOutcome | null) ?? null,
      points: null,
      pointsReversedAt: null,
      placementId: tour.id,
      // Both readings travel with the removal, so the client derives the pages
      // with the same function the API would.
      meterStart: tour.meterStart,
      meterEnd: tour.meterEnd,
      pagesPrinted: tour.pagesPrinted,
      consumptions: [],
      note: tour.note,
    });
  }

  for (const event of services) {
    events.push({
      id: `serviced:${event.id}`,
      at: event.performedAt,
      kind: "serviced",
      actorName: event.performedByName,
      deviceName: null,
      serviceKindName: event.serviceKindName,
      outcome: null,
      points: event.points,
      pointsReversedAt: event.pointsReversedAt,
      // A service happens to a cartridge on the bench, not inside a printer.
      placementId: null,
      meterStart: null,
      meterEnd: null,
      pagesPrinted: null,
      consumptions: event.consumptions,
      note: event.notes,
    });
  }

  return events.sort((a, b) => b.at.localeCompare(a.at));
}

/** Where this part has been. The history the current status cannot tell you. */
export async function partHistory(
  id: string,
  companyId: string,
  ctx: AuthContext,
): Promise<Placement[]> {
  await requirePart(id, companyId, ctx);
  return (await repo.placementsFor(id, companyId)).map(toPlacement);
}
