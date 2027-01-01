// Author: Brijesh Dave <https://github.com/brijeshdave>
// Device sync service: the Snipe-IT connection, its runs, and applying them.
import type {
  DeviceSyncConfig,
  SaveDeviceSync,
  SnipeOptions,
  SyncRun,
  SyncRunSummary,
  SyncTargets,
} from "@reportly/shared";

import { http } from "@/services/http.js";

export const fetchSyncConfig = () => http.get<DeviceSyncConfig>("/device-sync");
export const saveSyncConfig = (input: SaveDeviceSync) =>
  http.put<DeviceSyncConfig>("/device-sync", input);
export const fetchSnipeOptions = () => http.get<SnipeOptions>("/device-sync/options");
export const fetchSyncTargets = () => http.get<SyncTargets>("/device-sync/targets");
export const fetchSyncRuns = () => http.get<SyncRunSummary[]>("/device-sync/runs");
export const fetchSyncRun = (id: string) => http.get<SyncRun>(`/device-sync/runs/${id}`);
export const previewSync = (removeOthers: boolean) =>
  http.post<SyncRun>("/device-sync/preview", { removeOthers });
export const syncNow = () => http.post<DeviceSyncConfig>("/device-sync/sync-now", {});
export const applySync = (id: string) => http.post<SyncRun>(`/device-sync/runs/${id}/apply`, {});
export const restoreSync = (id: string) =>
  http.post<{ restored: number; removed: number; kept: number }>(
    `/device-sync/runs/${id}/restore`,
    {},
  );
