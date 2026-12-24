// Author: Brijesh Dave <https://github.com/brijeshdave>
// Daily storage log service: the sheet, the volumes on it, and its figures. Sizes are GB.
import type {
  CreateVolume,
  DailyLogSettings,
  SaveStorageSheet,
  StorageSheet,
  StorageSummary,
  StorageVolume,
  UpdateVolume,
} from "@reportly/shared";

import { http } from "@/services/http.js";

export const fetchStorageSheet = (day?: string) =>
  http.get<StorageSheet>("/storage-log/sheet", { query: { day } });
export const saveStorageSheet = (day: string, input: SaveStorageSheet) =>
  http.put<StorageSheet>(`/storage-log/sheet/${day}`, input);
export const removeStorageReading = (id: string) =>
  http.delete<null>(`/storage-log/readings/${id}`);

export const fetchVolumes = () => http.get<StorageVolume[]>("/storage-log/volumes");
export const createVolume = (input: CreateVolume) =>
  http.post<StorageVolume>("/storage-log/volumes", input);
export const updateVolume = (id: string, input: UpdateVolume) =>
  http.put<StorageVolume>(`/storage-log/volumes/${id}`, input);
export const removeVolume = (id: string) => http.delete<null>(`/storage-log/volumes/${id}`);

export const fetchStorageLogSettings = () => http.get<DailyLogSettings>("/storage-log/settings");
export const saveStorageLogSettings = (input: DailyLogSettings) =>
  http.put<DailyLogSettings>("/storage-log/settings", input);

export const fetchStorageSummary = (query: { from: string; to: string; locationId?: string }) =>
  http.get<StorageSummary>("/storage-log/summary", { query });
