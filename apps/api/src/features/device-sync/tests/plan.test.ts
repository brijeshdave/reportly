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
  updateOnly: [] as string[],
  createNew: true,
  missing: "flag" as "flag" | "deactivate",
  newTypesDepartmentId: null as string | null,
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
  used: false,
  counted: false,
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

  it("pairs on serial and name together, but only when that is one machine each side", () => {
    const old = device({ assetTag: "RZ-213", identifier: "CZC1", name: "KOS-PC" });
    const same = asset(1, { name: "KOS-PC", asset_tag: "RZ000167", serial: "czc1" });
    const [paired] = planSync([same], [old], lookups, config).items;
    expect([paired?.action, paired?.deviceId]).toEqual(["update", "dev-1"]);

    const twice = planSync([same], [old, { ...old, id: "dev-2", assetTag: "X" }], lookups, config);
    expect(twice.items[0]?.action).toBe("create");
    // Its own tag is in Snipe-IT too, so that asset is the one it belongs to.
    const claimed = planSync(
      [same, asset(2, { name: "Other", asset_tag: "RZ-213" })],
      [old],
      lookups,
      config,
    );
    expect(claimed.items.map((i) => [i.externalId, i.deviceId])).toEqual([
      [1, null],
      [2, "dev-1"],
    ]);
  });

  it("plans one new type per name, and only when told which department", () => {
    const assets = [
      asset(1, { name: "A", category: "Monitors" }),
      asset(2, { name: "B", category: "monitors " }),
    ];
    expect(planSync(assets, [], lookups, config).counts.unmatched).toBe(2);
    const { items, names } = planSync(assets, [], lookups, {
      ...config,
      newTypesDepartmentId: "d-it",
    });
    expect(items.map((i) => changed(i).typeId)).toEqual(["new-type:monitors", "new-type:monitors"]);
    expect(names).toEqual([
      { target: "typeId", name: "Monitors", devices: 2, matchId: "new-type:monitors" },
    ]);
  });

  it("removes the rest only when asked, and never one with history", () => {
    const devices = [
      device({ id: "plain", assetTag: "A", identifier: "1" }),
      device({ id: "history", assetTag: "B", identifier: "2", used: true }),
    ];
    expect(planSync([], devices, lookups, config).items).toEqual([]);
    const { items } = planSync([], devices, lookups, { ...config, removeOthers: true });
    expect(items.map((i) => [i.deviceId, i.action])).toEqual([
      ["plain", "remove"],
      ["history", "missing"],
    ]);
    expect(changed(items[1])).toEqual({ status: "inactive" });
  });

  it("never matches on a serial alone", () => {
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

describe("a sync that must not hurt what it was not asked about", () => {
  const all = { ...config, removeOthers: true, missing: "deactivate" as const };

  it("leaves alone everything outside the categories chosen", () => {
    const devices = [
      device({ id: "linked", assetTag: "P-1", externalId: 2, typeId: "t-printer-it" }),
      device({ id: "tagged", assetTag: "P-2", identifier: "9", typeId: "t-switch" }),
      device({ id: "other-type", assetTag: "P-3", identifier: "8", typeId: "t-printer-hr" }),
      device({ id: "untyped", assetTag: "P-4", identifier: "7" }),
      device({ id: "old-switch", assetTag: "P-5", identifier: "6", typeId: "t-switch" }),
    ];
    const { items } = planSync(
      [
        asset(2, { name: "Printer", asset_tag: "P-1", category: "Printer" }),
        asset(3, { name: "Tagged", asset_tag: "P-2", category: "Printer" }),
      ],
      devices,
      lookups,
      { ...all, categories: ["Switch"] },
    );
    // Only the one of the chosen kind that Snipe-IT really does not have.
    expect(items.map((i) => [i.deviceId, i.action])).toEqual([["old-switch", "remove"]]);
  });

  it("only updates a printer with counters, never its type or status", () => {
    const printer = device({
      ...{ id: "printer", name: "Old name", assetTag: "P-1", typeId: "t-switch" },
      ...{ used: true, counted: true },
    });
    const { items, counts } = planSync(
      [
        asset(1, {
          ...{ name: "New name", asset_tag: "P-1", category: "Printer", location: "Kosamba" },
          ...{ "custom:Department (Asset)": "IT", status_type: "archived" },
        }),
      ],
      [printer],
      lookups,
      all,
    );
    expect(items[0]).toMatchObject({ action: "update", updateOnly: true, problems: [] });
    expect(changed(items[0])).toEqual({
      name: "New name",
      locationId: "l-kos",
      departmentId: "d-it",
    });
    expect(counts.updateOnly).toBe(1);
  });

  it("never removes or retires one, wherever it has gone", () => {
    const counted = { used: true, counted: true };
    const { items } = planSync(
      [],
      [
        device({ id: "typed-in", ...counted }),
        device({ id: "synced", assetTag: "X", externalId: 5, ...counted }),
      ],
      lookups,
      all,
    );
    expect(items.map((i) => [i.deviceId, i.action, i.changes])).toEqual([
      ["synced", "missing", []],
    ]);
  });

  it("adds nothing in a category that is only kept up to date", () => {
    const { items } = planSync(
      [
        asset(1, { name: "P9", asset_tag: "P-9", category: "Printer" }),
        asset(2, { name: "SW9", asset_tag: "S-9", category: "Switch" }),
      ],
      [device({ id: "p", assetTag: "P-1", typeId: "t-printer-it" })],
      lookups,
      { ...all, updateOnly: ["printer"] },
    );
    expect(items.map((i) => [i.label, i.action])).toEqual([
      ["P9", "skip"],
      ["SW9", "create"],
    ]);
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
