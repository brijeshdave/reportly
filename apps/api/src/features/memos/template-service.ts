// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memo templates: the ready-made ones, with a company's own version in place of any it has
// changed or switched off, and those it wrote itself.
import {
  type AuthContext,
  ERROR_CODES,
  type MemoTemplate,
  type MemoTemplateInput,
  PERMISSIONS,
  READY_MEMO_TEMPLATES,
  can,
} from "@reportly/shared";

import { AppError } from "@/core/errors.js";
import * as repo from "@/features/memos/template-repo.js";

type Row = Awaited<ReturnType<typeof repo.listTemplates>>[number];
const toTemplate = (row: Row): MemoTemplate => ({
  id: row.id,
  readyId: row.readyId,
  name: row.name,
  type: row.type,
  level: row.level as MemoTemplate["level"],
  subject: row.subject,
  body: row.body,
  evidenceKinds: row.evidenceKinds,
  isActive: row.isActive,
});

export async function templates(companyId: string): Promise<MemoTemplate[]> {
  const own = (await repo.listTemplates(companyId)).map(toTemplate);
  const replaced = new Set(own.map((t) => t.readyId));
  return [...READY_MEMO_TEMPLATES.filter((t) => !replaced.has(t.readyId)), ...own].sort((a, b) =>
    a.name.localeCompare(b.name),
  );
}

/** Those who may use them, and those who only look after them. Off ones are for the latter. */
export async function readTemplates(ctx: AuthContext, companyId: string): Promise<MemoTemplate[]> {
  const manages = can(ctx, PERMISSIONS.MEMOS_TEMPLATES);
  if (!manages && !can(ctx, PERMISSIONS.MEMOS_ISSUE)) {
    throw new AppError(403, ERROR_CODES.FORBIDDEN, "You may not read the memo templates.");
  }
  const all = await templates(companyId);
  return manages ? all : all.filter((t) => t.isActive);
}

async function nameFree(
  companyId: string,
  name: string,
  except: MemoTemplateInput | null,
  id?: string,
) {
  const same = (await templates(companyId)).find(
    (t) =>
      t.name.toLowerCase() === name.toLowerCase() &&
      !(id !== undefined && t.id === id) &&
      !(except?.readyId && t.readyId === except.readyId),
  );
  if (same) {
    const message = "There is already a template with this name.";
    throw new AppError(409, ERROR_CODES.CONFLICT, message, undefined, { name: message });
  }
}

export async function createTemplate(
  companyId: string,
  input: MemoTemplateInput,
): Promise<MemoTemplate> {
  if (input.readyId) {
    if (!READY_MEMO_TEMPLATES.some((t) => t.readyId === input.readyId)) {
      throw new AppError(400, ERROR_CODES.VALIDATION_ERROR, "That is not a ready-made template.");
    }
    const taken = (await templates(companyId)).some((t) => t.id && t.readyId === input.readyId);
    if (taken) {
      throw new AppError(
        409,
        ERROR_CODES.CONFLICT,
        "Somebody has changed this one already. Open it again.",
      );
    }
  }
  await nameFree(companyId, input.name, input);
  return toTemplate(await repo.insertTemplate(companyId, input));
}

const gone = () => new AppError(404, ERROR_CODES.NOT_FOUND, "Template not found");

export async function updateTemplate(
  companyId: string,
  id: string,
  input: MemoTemplateInput,
): Promise<MemoTemplate> {
  await nameFree(companyId, input.name, null, id);
  const row = await repo.updateTemplate(companyId, id, input);
  if (!row) throw gone();
  return toTemplate(row);
}

/** Memos already written keep their words. A ready-made one comes back as it was. */
export async function deleteTemplate(companyId: string, id: string): Promise<void> {
  if (!(await repo.deleteTemplate(companyId, id))) throw gone();
}
