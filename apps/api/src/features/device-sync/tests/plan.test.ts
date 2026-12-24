// Author: Brijesh Dave <https://github.com/brijeshdave>
// The comparison itself. Every rule here is one that would quietly damage a register
// if it were wrong.
import { DEFAULT_SYNC_MAP, type SyncItem } from "@reportly/shared";
import { describe, expect, it } from "vitest";

import { type PlanDevice, planSync } from "@/features/device-sync/plan.js";
import { decodeText, toAsset, type SnipeAsset } from "@/features/device-sync/snipe-client.js";

const lookups = {
  types: [
    { id: "t-switch", name: "Switch", departmentId: "d-it" },
    { id: "t-printer-it", name: "Printer", departmentId: "d-it" },
    { id: "t-printer-hr", name: "Printer", departmentId: "d-hr" },
  ],
  locations: [{ id: "l-kos", name: "Kosamba" }],
  departments: [
    { id: "d-it", name: "IT" },
    { id: "d-hr", name: "HR" },
  ],
};
const config = {
  fieldMap: DEFAULT_SYNC_MAP,
  companies: [] as string[],
  categories: [] as string[],
  createNew: true,
  missing: "flag" as "flag" | "deactivate",
  aliases: [] as {
    target: "typeId" | "locationId" | "departmentId";
    externalName: string;
    targetId: string;
  }[],
};

const asset = (id: number, fields: Record<string, string>): SnipeAsset => ({ id, fields });
const device = (over: Partial<PlanDevice>): PlanDevice => ({
  id: "dev-1",
  name: "SW-01",
  identifier: "S1",
  assetTag: "RZ-1",
  typeId: null,
  locationId: null,
  departmentId: null,
  status: "active",
  externalId: null,
  ...over,
});
const changed = (item: SyncItem | undefined) =>
  Object.fromEntries((item?.changes ?? []).map((c) => [c.target, c.after]));

describe("planSync", () => {
  it("creates a device, matching names whatever their case and spacing", () => {
    const { items } = planSync(
      [
        asset(7, {
          name: "SW-09",
          asset_tag: "RZ-9",
          serial: "S9",
          category: " switch ",
          location: "KOSAMBA",
          "custom:Department (Asset)": "it",
          status_type: "deployable",
        }),
      ],
      [],
      lookups,
      config,
    );
    expect(items[0]?.action).toBe("create");
    expect(changed(items[0])).toEqual({
      name: "SW-09",
      assetTag: "RZ-9",
      identifier: "S9",
      typeId: "t-switch",
      locationId: "l-kos",
      departmentId: "d-it",
      status: "active",
    });
  });

  it("never matches on a serial", () => {
    // The real register has one serial on a switch and on an access point.
    const { items } = planSync(
      [asset(1, { name: "AP-01", asset_tag: "RZ-2", serial: "S1" })],
      [device({})],
      lookups,
      config,
    );
    expect(items.map((i) => [i.action, i.deviceId])).toEqual([["create", null]]);
  });

  it("matches by tag once, then by the remembered pairing when the tag changes", () => {
    const first = planSync(
      [asset(1, { name: "SW-01", asset_tag: "rz-1", serial: "S1" })],
      [device({})],
      lookups,
      config,
    ).items[0];
    expect([first?.action, first?.deviceId, first?.newlyMatched]).toEqual([
      "update",
      "dev-1",
      true,
    ]);

    const later = planSync(
      [asset(1, { name: "SW-01", asset_tag: "RZ-500", serial: "S1" })],
      [device({ externalId: 1 })],
      lookups,
      config,
    ).items[0];
    expect(later?.deviceId).toBe("dev-1");
    expect(changed(later)).toEqual({ assetTag: "RZ-500" });
  });

  it("creates no site, type or department, leaves the old value and says which name", () => {
    const { items, counts } = planSync(
      [asset(1, { name: "SW-01", asset_tag: "RZ-1", serial: "S1", location: "HO Surat" })],
      [device({ externalId: 1, locationId: "l-kos" })],
      lookups,
      config,
    );
    expect(items[0]?.changes).toEqual([]);
    expect(items[0]?.problems).toEqual(['No site here is called "HO Surat"']);
    expect(counts.unmatched).toBe(1);
  });

  it("follows a name somebody has matched by hand", () => {
    const { items } = planSync(
      [asset(1, { name: "SW-01", asset_tag: "RZ-1", serial: "S1", location: "HO  Surat" })],
      [device({ externalId: 1 })],
      lookups,
      {
        ...config,
        aliases: [{ target: "locationId", externalName: "ho surat", targetId: "l-kos" }],
      },
    );
    expect(changed(items[0])).toEqual({ locationId: "l-kos" });
  });

  it("reads a type name within the department, where two departments share one", () => {
    const type = (department: string) =>
      planSync(
        [
          asset(1, {
            name: "P",
            category: "Printer",
            "custom:Department (Asset)": department,
          }),
        ],
        [],
        lookups,
        config,
      ).items[0];
    expect(changed(type("HR")).typeId).toBe("t-printer-hr");
    expect(type("")?.problems).toEqual(['More than one type here is called "Printer"']);
  });

  it("does not erase with a blank, and respects fill-only", () => {
    const { items, counts } = planSync(
      [asset(1, { name: "Other name", asset_tag: "RZ-1", serial: "" })],
      [device({ externalId: 1 })],
      lookups,
      { ...config, fieldMap: { ...DEFAULT_SYNC_MAP, name: { source: "name", mode: "fill" } } },
    );
    expect(items).toEqual([]);
    expect(counts.unchanged).toBe(1);
  });

  it("skips a tag Snipe-IT holds twice rather than choosing one", () => {
    const { items } = planSync(
      [asset(1, { asset_tag: "RZ-1" }), asset(2, { asset_tag: "RZ-1" })],
      [device({})],
      lookups,
      config,
    );
    expect(items.map((i) => i.action)).toEqual(["skip", "skip"]);
  });

  it("calls a device missing only if it came from there", () => {
    const devices = [
      device({ id: "typed-in", assetTag: "X-1" }),
      device({ id: "synced", assetTag: "X-2", externalId: 5 }),
    ];
    const flagged = planSync([], devices, lookups, config);
    expect(flagged.items.map((i) => [i.deviceId, i.changes.length])).toEqual([["synced", 0]]);
    const retired = planSync([], devices, lookups, { ...config, missing: "deactivate" });
    expect(changed(retired.items[0])).toEqual({ status: "inactive" });
  });

  it("keeps to the companies and categories chosen", () => {
    const { counts } = planSync(
      [asset(1, { name: "A", company: "Rayzon Solar" }), asset(2, { name: "B", company: "Other" })],
      [],
      lookups,
      { ...config, companies: ["rayzon solar"] },
    );
    expect(counts.create).toBe(1);
  });
});

describe("reading Snipe-IT", () => {
  it("undoes the HTML escaping, once", () => {
    expect(decodeText("R &amp; D")).toBe("R & D");
    expect(decodeText("Jane&#039;s &quot;PC&quot;")).toBe('Jane\'s "PC"');
    expect(decodeText("&amp;lt;")).toBe("&lt;");
    expect(decodeText(null)).toBe("");
  });

  it("reads custom fields by name, and an empty set sent as a list", () => {
    const row = {
      id: 3,
      name: "A",
      custom_fields: { "Department (Asset)": { field: "_snipeit_department_2", value: "IT" } },
    };
    expect(toAsset(row)?.fields["custom:Department (Asset)"]).toBe("IT");
    expect(toAsset({ id: 3, custom_fields: [] })?.id).toBe(3);
    expect(toAsset({ name: "no id" })).toBeNull();
  });
});
