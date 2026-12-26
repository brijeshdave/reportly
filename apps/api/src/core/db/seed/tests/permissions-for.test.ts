// Author: Brijesh Dave <https://github.com/brijeshdave>
// Guards the system-role permission mapping (pure; no DB). The full idempotent
// seed is exercised against a real database in the Step 2 verify.
import { ALL_PERMISSIONS } from "@reportly/shared";
import { describe, expect, it } from "vitest";

import { AREA_ROLES, permissionsFor } from "@/core/db/seed/index.js";

describe("permissionsFor", () => {
  it("Superadmin gets every permission; Admin gets everything but the irreversible", () => {
    expect(permissionsFor("Superadmin")).toHaveLength(ALL_PERMISSIONS.length);

    // An administrator runs the system day to day. Deleting a record takes its
    // history with it, restoring replaces the database, and debug mode raises log
    // volume for every company — none of them is day-to-day administration.
    const admin = permissionsFor("Admin");
    // Every deletion except withdrawing your own comment, which is not removing
    // somebody else's record — see OWN_RECORD_DELETES.
    expect(admin.filter((p) => p.endsWith(":delete"))).toEqual(["comments:delete"]);
    expect(admin).not.toContain("backups:manage");
    expect(admin).not.toContain("debug:toggle");
    expect(admin).not.toContain("features:manage");
    // Staying in while the app is closed is given to people on purpose.
    expect(admin).not.toContain("maintenance:manage");
    expect(admin).not.toContain("maintenance:work");
    // Nor does any job-shaped role: what a company gets is the superadmin's.
    expect(AREA_ROLES.filter((r) => r.permissions.includes("features:manage"))).toEqual([]);
    expect(admin).toContain("users:update");
    expect(admin).toContain("settings:manage");
  });

  it("Manager can read/create/update but not delete, and can appraise reports", () => {
    const manager = permissionsFor("Manager");
    expect(manager).toContain("users:update");
    expect(manager).not.toContain("users:reset-password");
    expect(manager).not.toContain("roles:clone");
    // Appraising a downline's reports is a manager act; it ends in :appraise, so it
    // is granted explicitly rather than by the read/create/update regex.
    expect(manager).toContain("journal:appraise");
    expect(manager).not.toContain("journal-config:manage");
  });

  it("Member is read-only, except for their own reports, downtime, files and tasks", () => {
    const member = permissionsFor("Member");
    // The non-read grants, and why each is here: everyone files their own reports,
    // and the person who filed one is the person standing at the machine that went
    // down, so they record and close its downtime too, and attach the photo of it.
    // tasks:update is how the person a task was given to marks it done.
    // comments:update lets them correct their own remark — but NOT delete it, which
    // is why comments:delete is absent below. The service still limits every one of
    // these to their own record.
    const writes = [
      "journal:create",
      "downtime:write",
      "attachments:write",
      "tasks:update",
      // Their own day: a member may give themselves work, and only themselves.
      // `tasks:create` (yourself *or anyone below you*) stays a manager's.
      "tasks:create-own",
      "comments:update",
      // Members log their own routine occurrences.
      "routines:log",
    ];
    expect(member).toEqual(expect.arrayContaining(writes));
    expect(member).toContain("journal:read");
    // Nothing else that isn't a plain read.
    expect(member.every((p) => p.endsWith(":read") || writes.includes(p))).toBe(true);
    expect(member).not.toContain("journal:appraise");
    expect(member).not.toContain("assets:create");
    // Correcting your own words is a Member's; erasing them, or touching anyone
    // else's, is not.
    expect(member).not.toContain("comments:delete");
    expect(member).not.toContain("comments:moderate");
  });
});

describe("AREA_ROLES", () => {
  it("grants only what its own area needs", () => {
    const byName = new Map(AREA_ROLES.map((r) => [r.name, r.permissions]));

    // An assets admin runs the register — and nothing outside it. Deleting from it
    // is the superadmin tier's, which is the whole point of the re-cut.
    const assets = byName.get("Assets & devices admin")!;
    expect(assets).not.toContain("assets:delete");
    expect(byName.get("Assets & devices superadmin")!).toContain("assets:delete");
    expect(assets).toContain("devices:create");
    expect(assets).not.toContain("users:read");
    expect(assets).not.toContain("settings:manage");

    // A viewer reads and no more.
    expect(byName.get("Assets & devices viewer")!.every((p) => p.endsWith(":read"))).toBe(true);

    // A reports role has to be able to read the journal a report is built from —
    // and reports and analytics are separate roles now, so neither carries the other.
    expect(byName.get("Reports viewer")!).toContain("journal:read");
    expect(byName.get("Reports viewer")!).not.toContain("reports:manage");
    expect(byName.get("Reports viewer")!).not.toContain("analytics:view");
    expect(byName.get("Reports admin")!).toContain("reports:manage");
    expect(byName.get("Analytics viewer")!).toContain("analytics:view");
    expect(byName.get("Analytics viewer")!).not.toContain("reports:manage");

    // A report family is exactly its own family: the shift lead's roster reports
    // carry no cartridge figures.
    const shiftReports = byName.get("Shift reports viewer")!;
    expect(shiftReports).toContain("reports:view:shift_roster");
    expect(shiftReports).not.toContain("reports:view:part_register");

    // Tasks and downtime are different jobs; neither role grants the other's work.
    expect(byName.get("Tasks admin")!).not.toContain("downtime:write");
    expect(byName.get("Downtime recorder")!).not.toContain("tasks:create");
    // The tier that was asked for: works on what they are given, hands out nothing.
    expect(byName.get("Tasks editor")!).toContain("tasks:update");
    expect(byName.get("Tasks editor")!).not.toContain("tasks:create");

    // Seeing your own standing does not carry the right to enumerate the org.
    expect(byName.get("Points & leaderboard viewer")!).not.toContain("departments:read");
  });

  it("keeps the destructive and bulk verbs to the admin tier", () => {
    const byName = new Map(AREA_ROLES.map((r) => [r.name, r.permissions]));

    // The whole point of the middle tier: daily work without the ability to
    // delete anything or bulk-load over it.
    const editor = byName.get("Assets & devices editor")!;
    expect(editor).toContain("assets:update");
    expect(editor).not.toContain("assets:delete");
    expect(editor).not.toContain("assets:import");

    // Access editor onboards people but cannot take over an account or invent
    // new access.
    const access = byName.get("Access editor")!;
    expect(access).toContain("users:create");
    expect(access).toContain("groups:assign");
    expect(access).not.toContain("users:reset-password");
    expect(access).not.toContain("users:manage-2fa");
    expect(access).not.toContain("roles:create");

    // System editor watches the system without being able to reconfigure it or
    // restore over the database.
    const system = byName.get("System editor")!;
    expect(system).toContain("logs:view");
    expect(system).toContain("audit:view");
    expect(system).not.toContain("settings:manage");
    expect(system).not.toContain("backups:manage");
    expect(system).not.toContain("debug:toggle");
  });

  it("gives the shifts middle tier approval without the schedule", () => {
    // shifts:approve and shifts:manage are separate permissions precisely so this
    // role can exist: decide a swap, do not own the roster.
    const byName = new Map(AREA_ROLES.map((r) => [r.name, r.permissions]));
    const editor = byName.get("Shifts editor")!;
    expect(editor).toContain("shifts:approve");
    expect(editor).not.toContain("shifts:manage");
  });

  it("puts backups behind their own role rather than only full admin", () => {
    // Restoring replaces the database. It should be delegable without handing
    // over everything else, which before this it was not.
    const byName = new Map(AREA_ROLES.map((r) => [r.name, r.permissions]));
    expect(byName.get("Backup operator")!).toEqual(["backups:manage"]);
  });

  it("names every role uniquely, and grants something", () => {
    const names = AREA_ROLES.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    expect(AREA_ROLES.every((r) => r.permissions.length > 0)).toBe(true);
  });
});

describe("the broad ladder", () => {
  // Superadmin ⊇ Admin ⊇ Manager ⊇ Member ⊇ Viewer. Stated as a test because the
  // tiers are computed by four separate rules, and a permission granted to a lower
  // tier but not the one above it is drift nobody notices until somebody is
  // promoted and loses a screen.
  const LADDER = ["Superadmin", "Admin", "Manager", "Member", "Viewer"] as const;

  it("each tier holds everything the tier below it holds", () => {
    for (let i = 0; i < LADDER.length - 1; i += 1) {
      const above = new Set(permissionsFor(LADDER[i]!));
      const below = permissionsFor(LADDER[i + 1]!);
      const missing = below.filter((p) => !above.has(p));
      expect(missing, `${LADDER[i]} is missing what ${LADDER[i + 1]} holds`).toEqual([]);
    }
  });

  it("Viewer looks and touches nothing", () => {
    const viewer = permissionsFor("Viewer");
    expect(
      viewer.filter((p) => !p.endsWith(":read")),
      "a viewer holding a verb",
    ).toEqual([]);

    expect(viewer).toContain("journal:read");
    expect(viewer).not.toContain("journal:create");
    // The management figures are not part of "read-only across the app": each has a
    // role of its own, so handing them out stays a decision.
    expect(viewer).not.toContain("analytics:view");
    expect(viewer).not.toContain("audit:view");
  });

  it("gives the end-user register its own job, and keeps deletion a tier up", () => {
    const byName = new Map(AREA_ROLES.map((r) => [r.name, r.permissions]));

    // Reported as missing after the feature shipped: the five keys existed and were
    // enforced, but the only role that held them was "Journal admin" — so the person
    // whose job is the register had to be given the journal as well.
    const admin = byName.get("End users admin")!;
    expect(admin).toContain("end-users:create");
    expect(admin).toContain("end-users:import");
    // Its own area, so its own tier rule: an edit shows in the history, a deletion
    // takes the history — and here the history is what the reports are made of.
    expect(admin).not.toContain("end-users:delete");
    expect(byName.get("End users superadmin")!).toContain("end-users:delete");

    // The middle tier keeps the list straight without the bulk load.
    const editor = byName.get("End users editor")!;
    expect(editor).toContain("end-users:update");
    expect(editor).not.toContain("end-users:import");
    expect(editor).not.toContain("end-users:delete");

    // Filing an entry names people, so every journal tier reads the list — and
    // reads is all it does. Maintaining it is not a journal administrator's job.
    const journal = byName.get("Journal admin")!;
    expect(journal).toContain("end-users:read");
    expect(journal).not.toContain("end-users:create");
    expect(journal).not.toContain("end-users:import");
    expect(byName.get("Journal editor")!).toContain("end-users:read");
  });

  it("every permission is reachable from some role", () => {
    // Otherwise a key exists, is enforced, and can be granted to nobody — which is
    // a permission that silently forbids the thing it names.
    const granted = new Set([
      ...LADDER.flatMap((role) => permissionsFor(role)),
      ...AREA_ROLES.flatMap((role) => role.permissions),
    ]);
    expect(ALL_PERMISSIONS.filter((p) => !granted.has(p))).toEqual([]);
  });
});
