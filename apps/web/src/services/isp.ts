// Author: Brijesh Dave <https://github.com/brijeshdave>
// Internet links service: the links, their webhooks, outages and figures.
import type {
  IspAlerts,
  IspCredentials,
  IspEvent,
  IspLink,
  IspOutage,
  IspSummary,
  IspWebhook,
  RecordSignal,
  SaveIspLink,
  UpdateOutage,
} from "@reportly/shared";

import type { ImportOutcome } from "@/components/import-dialog.js";
import { API_BASE, download, http } from "@/services/http.js";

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

export const createWebhook = (id: string) => http.post<IspWebhook>(`/isp/links/${id}/webhook`);
export const revokeWebhook = (id: string) => http.delete<null>(`/isp/links/${id}/webhook`);
/** The whole address a monitoring tool calls. */
export const webhookUrl = (path: string) => `${window.location.origin}${API_BASE}${path}`;

export const fetchEvents = (id: string) => http.get<IspEvent[]>(`/isp/links/${id}/events`);
export const recordSignal = (id: string, input: RecordSignal) =>
  http.post<IspLink>(`/isp/links/${id}/events`, input);

export const fetchOutages = (query: SpanQuery) => http.get<IspOutage[]>("/isp/outages", { query });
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
