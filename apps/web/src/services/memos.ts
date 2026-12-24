// Author: Brijesh Dave <https://github.com/brijeshdave>
// Memos service.
import type {
  Memo,
  MemoDetail,
  MemoEvidence,
  MemoPerson,
  MemoSettings,
  SaveMemo,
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
export const closeMemo = (id: string, note: string | null) =>
  http.post<MemoDetail>(`/memos/${id}/close`, { note });
export const withdrawMemo = (id: string, reason: string) =>
  http.post<MemoDetail>(`/memos/${id}/withdraw`, { reason });

export const fetchMemoSettings = () => http.get<MemoSettings>("/memos/settings");
export const saveMemoSettings = (input: MemoSettings) =>
  http.put<MemoSettings>("/memos/settings", input);
