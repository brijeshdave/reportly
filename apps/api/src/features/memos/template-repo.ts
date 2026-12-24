// Author: Brijesh Dave <https://github.com/brijeshdave>
// A company's own memo templates.
import type { MemoTemplateInput } from "@reportly/shared";
import { and, asc, eq } from "drizzle-orm";

import { db } from "@/core/db/index.js";
import { memoTemplates } from "@/core/db/schema.js";

export const listTemplates = (companyId: string) =>
  db
    .select()
    .from(memoTemplates)
    .where(eq(memoTemplates.companyId, companyId))
    .orderBy(asc(memoTemplates.name));

export async function insertTemplate(companyId: string, input: MemoTemplateInput) {
  const [row] = await db
    .insert(memoTemplates)
    .values({ companyId, ...input })
    .returning();
  return row!;
}

export async function updateTemplate(companyId: string, id: string, input: MemoTemplateInput) {
  // Which ready-made one it stands for was settled when it was made.
  const { readyId: _readyId, ...set } = input;
  const [row] = await db
    .update(memoTemplates)
    .set({ ...set, updatedAt: new Date() })
    .where(and(eq(memoTemplates.companyId, companyId), eq(memoTemplates.id, id)))
    .returning();
  return row ?? null;
}

export async function deleteTemplate(companyId: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(memoTemplates)
    .where(and(eq(memoTemplates.companyId, companyId), eq(memoTemplates.id, id)))
    .returning({ id: memoTemplates.id });
  return rows.length > 0;
}
