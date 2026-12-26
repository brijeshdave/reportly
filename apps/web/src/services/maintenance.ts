// Author: Brijesh Dave <https://github.com/brijeshdave>
// Maintenance mode calls. Asking whether it is on needs no sign-in.
import type { Maintenance, SaveMaintenance } from "@reportly/shared";

import { http } from "@/services/http.js";

export const fetchMaintenance = () => http.get<Maintenance>("/maintenance");
export const saveMaintenance = (input: SaveMaintenance) =>
  http.put<Maintenance>("/maintenance", input);
export const endMaintenance = () => http.delete<Maintenance>("/maintenance");
