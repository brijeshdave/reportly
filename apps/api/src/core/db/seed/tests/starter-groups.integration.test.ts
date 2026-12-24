// Author: Brijesh Dave <https://github.com/brijeshdave>
// The ready-made groups: complete on a fresh install, and the administrator's afterwards.
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, it } from "vitest";

import { db } from "@/core/db/index.js";
import { appPool, logPool } from "@/core/db/pool.js";
import { groupRoles, groups, groupUsers, roles, settings } from "@/core/db/schema.js";
import { STARTER_GROUPS, seedDatabase } from "@/core/db/seed/index.js";
import { resetDb } from "../../../../../test/reset-db.js";

afterAll(async () => {
  await appPool.end();
  await logPool.end();
});
beforeEach(async () => {
  await resetDb();
});

const rolesOf = async (name: string) =>
  (
    await db
      .select({ role: roles.name })
      .from(groups)
      .innerJoin(groupRoles, eq(groupRoles.groupId, groups.id))
      .innerJoin(roles, eq(roles.id, groupRoles.roleId))
      .where(eq(groups.name, name))
  ).map((r) => r.role);
const exists = async (name: string) =>
  (await db.select().from(groups).where(eq(groups.name, name))).length === 1;

it("gives each its roles, and puts nobody in them", async () => {
  for (const group of STARTER_GROUPS) {
    expect((await rolesOf(group.name)).sort()).toEqual([...group.roles].sort());
  }
  // The superadmin, in their own group.
  expect(await db.select().from(groupUsers)).toHaveLength(1);
});

it("does not bring back one that was deleted, or refill one that was changed", async () => {
  await db.delete(groups).where(eq(groups.name, "Memo issuers"));
  const [kept] = await db.select().from(groups).where(eq(groups.name, "Storage log team"));
  await db.delete(groupRoles).where(eq(groupRoles.groupId, kept!.id));
  await seedDatabase();
  expect(await exists("Memo issuers")).toBe(false);
  expect(await rolesOf("Storage log team")).toEqual([]);
});

it("adds only what is new to an older install, and leaves a group already there alone", async () => {
  await db
    .update(settings)
    .set({ value: ["Memo issuers"] })
    .where(eq(settings.namespace, "seed"));
  await db.delete(groups).where(eq(groups.isSystem, false));
  await db.insert(groups).values({ name: "Printer counter team" });
  await seedDatabase();
  expect(await exists("Memo issuers")).toBe(false);
  expect(await rolesOf("Printer counter team")).toEqual([]);
  expect(await rolesOf("Memo administrators")).toEqual(["Memo admin"]);
});
