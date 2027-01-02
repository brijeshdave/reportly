// Author: Brijesh Dave <https://github.com/brijeshdave>
// Internet links service: the links, their webhooks, outages and figures.
import type {
  AddSrUpdate,
  EditSr,
  Filter,
  IspSr,
  IspSrDetail,
  RaiseSr,
  IspAlerts,
  IspCredentials,
  IspEvent,
  IspLink,
  IspOutage,
  IspSharedWebhook,
  IspSummary,
  IspWebhook,
  MatchMonitor,
  RecordSignal,
  SaveIspLink,
  SaveIspWebhook,
  SaveSharedWebhook,
  UpdateOutage,
} from "@reportly/shared";

import type { ImportOutcome } from "@/components/import-dialog.js";
import { API_BASE, download, http } from "@/services/http.js";
import { fetchList } from "@/services/list.js";

type SpanQuery = {
  from: string;
  to: string;
  locationId?: string;
};

export const fetchLinks = () => http.get<IspLink[]>("/isp/links");
export const createLink = (input: SaveIspLink) => http.post<IspLink>("/isp/links", input);
export const updateLink = (id: string, input: SaveIspLink) =>
  http.put<IspLink>(`/isp/links/${id}`, input);
export const fetchCredentials = (id: string) =>
  http.get<IspCredentials>(`/isp/links/${id}/credentials`);

const hooks = (linkId: string) => `/isp/links/${linkId}/webhooks`;
export const createWebhook = (linkId: string, input: SaveIspWebhook) =>
  http.post<IspWebhook>(hooks(linkId), input);
export const updateWebhook = (linkId: string, id: string, input: SaveIspWebhook) =>
  http.put<IspLink>(`${hooks(linkId)}/${id}`, input);
export const replaceSecret = (linkId: string, id: string) =>
  http.post<IspWebhook>(`${hooks(linkId)}/${id}/secret`);
export const revokeWebhook = (linkId: string, id: string) =>
  http.delete<null>(`${hooks(linkId)}/${id}`);
const shared = "/isp/webhooks";
export const fetchSharedWebhooks = () => http.get<IspSharedWebhook[]>(shared);
export const fetchSharedWebhookNames = () =>
  http.get<{ id: string; name: string }[]>(`${shared}/names`);
export const createSharedWebhook = (input: SaveSharedWebhook) =>
  http.post<IspWebhook>(shared, input);
export const renameSharedWebhook = (id: string, input: SaveSharedWebhook) =>
  http.put<null>(`${shared}/${id}`, input);
export const replaceSharedSecret = (id: string) => http.post<IspWebhook>(`${shared}/${id}/secret`);
export const revokeSharedWebhook = (id: string) => http.delete<null>(`${shared}/${id}`);
export const matchMonitor = (id: string, input: MatchMonitor) =>
  http.post<null>(`${shared}/${id}/monitors`, input);
/** The whole address a monitoring tool calls. */
export const webhookUrl = (path: string) => `${window.location.origin}${API_BASE}${path}`;

export const fetchEvents = (id: string) => http.get<IspEvent[]>(`/isp/links/${id}/events`);
export const recordSignal = (id: string, input: RecordSignal) =>
  http.post<IspLink>(`/isp/links/${id}/events`, input);

export const fetchOutage = (id: string) => http.get<IspOutage>(`/isp/outages/${id}`);
export const setOutageResolved = (id: string, resolved: boolean) =>
  http.put<IspOutage>(`/isp/outages/${id}/resolved`, { resolved });
/** Past outages short enough to be resolved by themselves. */
export const countShortOutages = () => http.get<{ count: number }>("/isp/outages/short");
export const resolveShortOutages = () => http.post<{ count: number }>("/isp/outages/short");

/** The newest of something about one link, for choosing from. */
const newest = async <T>(path: string, sortBy: string, filters: Filter[]): Promise<T[]> =>
  (await fetchList<T>(path, { page: 1, pageSize: 20, sortBy, sortDir: "desc", filters })).data;
const is = (field: string, value: string): Filter => ({ field, op: "eq", value });
export const fetchOutagesWithoutSr = (linkId: string) =>
  newest<IspOutage>("/isp/outages", "startedAt", [is("linkId", linkId), is("srState", "none")]);
export const fetchOpenSrs = (linkId: string) =>
  newest<IspSr>("/isp/requests", "raisedAt", [is("linkId", linkId), is("status", "open")]);

const requests = "/isp/requests";
export const fetchSr = (id: string) => http.get<IspSrDetail>(`${requests}/${id}`);
export const raiseSr = (input: RaiseSr) => http.post<IspSrDetail>(requests, input);
export const editSr = (id: string, input: EditSr) =>
  http.put<IspSrDetail>(`${requests}/${id}`, input);
export const addSrUpdate = (id: string, input: AddSrUpdate) =>
  http.post<IspSrDetail>(`${requests}/${id}/updates`, input);
export const updateOutage = (id: string, input: UpdateOutage) =>
  http.put<IspOutage>(`/isp/outages/${id}`, input);

export const fetchIspSummary = (query: SpanQuery) =>
  http.get<IspSummary>("/isp/summary", { query });
export const fetchIspAlerts = () => http.get<IspAlerts>("/isp/settings");
export const saveIspAlerts = (input: IspAlerts) => http.put<IspAlerts>("/isp/settings", input);

export const downloadLinkTemplate = () =>
  download("/isp/links/import/template", "isp-links-template.xlsx");
export const importLinks = (file: File) => {
  const form = new FormData();
  form.append("file", file);
  return http.postForm<ImportOutcome>("/isp/links/import", form);
};
