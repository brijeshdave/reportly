// Author: Brijesh Dave <https://github.com/brijeshdave>
// Daily printer log service: the sheet, the printers on it, and its figures.
import type {
  LoggedPrinter,
  PrintLogSettings,
  PrintSheet,
  PrintSummary,
  SavePrintLogSettings,
  SavePrintSheet,
  SetCounter,
} from "@reportly/shared";

import { http } from "@/services/http.js";

export const fetchPrintSheet = (day?: string) =>
  http.get<PrintSheet>("/print-log/sheet", { query: { day } });
export const savePrintSheet = (day: string, input: SavePrintSheet) =>
  http.put<PrintSheet>(`/print-log/sheet/${day}`, input);
export const setPrinterCounter = (deviceId: string, input: SetCounter) =>
  http.post<PrintSheet>(`/print-log/printers/${deviceId}/counter`, input);
export const removePrintReading = (id: string) => http.delete<null>(`/print-log/readings/${id}`);

export const fetchLoggedPrinters = () => http.get<LoggedPrinter[]>("/print-log/printers");
export const addLoggedPrinters = (input: { deviceIds?: string[]; typeId?: string }) =>
  http.post<{ added: number }>("/print-log/printers", input);
export const removeLoggedPrinter = (deviceId: string) =>
  http.delete<null>(`/print-log/printers/${deviceId}`);

export const fetchPrintLogSettings = () => http.get<PrintLogSettings>("/print-log/settings");
export const savePrintLogSettings = (input: SavePrintLogSettings) =>
  http.put<PrintLogSettings>("/print-log/settings", input);

export const fetchPrintSummary = (query: { from: string; to: string; locationId?: string }) =>
  http.get<PrintSummary>("/print-log/summary", { query });
