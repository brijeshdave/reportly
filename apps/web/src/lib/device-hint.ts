// Author: Brijesh Dave <https://github.com/brijeshdave>
// The second line under a device in a picker: what tells two similar names apart.
import type { Device } from "@reportly/shared";

/** Type first, as that is what people look for; then the ids, then where and whose. */
export function deviceHint(
  device: Pick<
    Device,
    "typeName" | "assetTag" | "identifier" | "locationName" | "departmentName"
  > & { model?: string | null },
): string {
  return [
    device.typeName,
    device.model,
    device.assetTag,
    device.identifier,
    device.locationName,
    device.departmentName,
  ]
    .filter(Boolean)
    .join(" · ");
}
