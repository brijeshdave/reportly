// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memos service.
import type {
  IssuedBatch,
  Memo,
  MemoDetail,
  MemoEvidence,
  MemoFigures,
  MemoNote,
  MemoOutcome,
  MemoPerson,
  MemoPersonRecord,
  MemoSettings,
  MemoSummary,
  MemoTemplate,
  SaveMemo,
  SaveMemoNotes,
  SaveMemoTemplate,
  SaveMemos,
  UpdateMemoNote,
} from "@reportly/shared";

import { http } from "@/services/http.js";

export const fetchMemos = () => http.get<Memo[]>("/memos");
export const fetchMemo = (id: string) => http.get<MemoDetail>(`/memos/${id}`);
export const fetchMemoPeople = () => http.get<MemoPerson[]>("/memos/people");
export const fetchMemoEvidence = (userId: string, query: { from: string; to: string }) =>
  http.get<MemoEvidence>(`/memos/people/${userId}/evidence`, { query });

export const createMemo = (input: SaveMemo) => http.post<MemoDetail>("/memos", input);
export const updateMemo = (id: string, input: SaveMemo) =>
  http.put<MemoDetail>(`/memos/${id}`, input);
export const discardMemo = (id: string) => http.delete<null>(`/memos/${id}`);
export const issueMemo = (id: string) => http.post<MemoDetail>(`/memos/${id}/issue`);
export const acknowledgeMemo = (id: string, reply: string | null) =>
  http.post<MemoDetail>(`/memos/${id}/acknowledge`, { reply });
export const replyToMemo = (id: string, reply: string) =>
  http.post<MemoDetail>(`/memos/${id}/reply`, { reply });
export const closeMemo = (
  id: string,
  input: { note: string | null; outcome: MemoOutcome | null },
) => http.post<MemoDetail>(`/memos/${id}/close`, input);
export const withdrawMemo = (id: string, reason: string) =>
  http.post<MemoDetail>(`/memos/${id}/withdraw`, { reason });

export const createMemos = (input: SaveMemos) =>
  http.post<{ batchId: string; memos: number }>("/memos/batches", input);
export const fetchMemoBatch = (id: string) => http.get<MemoDetail[]>(`/memos/batches/${id}`);
export const issueMemoBatch = (id: string) => http.post<IssuedBatch>(`/memos/batches/${id}/issue`);

export const fetchMemoFigures = () => http.get<MemoFigures[]>("/memos/people/figures");
export const fetchMemoRecord = (userId: string) =>
  http.get<MemoPersonRecord>(`/memos/people/${userId}/record`);
export const fetchMemoSummary = (query: { from: string; to: string }) =>
  http.get<MemoSummary>("/memos/summary", { query });

export const fetchOpenNotes = () => http.get<MemoNote[]>("/memos/notes");
export const addMemoNotes = (input: SaveMemoNotes) =>
  http.post<{ added: number }>("/memos/notes", input);
export const updateMemoNote = (id: string, input: UpdateMemoNote) =>
  http.put<MemoNote>(`/memos/notes/${id}`, input);
export const deleteMemoNote = (id: string) => http.delete<null>(`/memos/notes/${id}`);

export const fetchMemoTemplates = () => http.get<MemoTemplate[]>("/memos/templates");
export const createMemoTemplate = (input: SaveMemoTemplate) =>
  http.post<MemoTemplate>("/memos/templates", input);
export const updateMemoTemplate = (id: string, input: SaveMemoTemplate) =>
  http.put<MemoTemplate>(`/memos/templates/${id}`, input);
export const deleteMemoTemplate = (id: string) => http.delete<null>(`/memos/templates/${id}`);

export const fetchMemoSettings = () => http.get<MemoSettings>("/memos/settings");
export const saveMemoSettings = (input: MemoSettings) =>
  http.put<MemoSettings>("/memos/settings", input);
