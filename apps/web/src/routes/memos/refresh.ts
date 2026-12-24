// Author: Brijesh Dave <https://github.com/brijeshdave>
// After a memo or a note changes, everything counted from them is out of date.
import type { QueryClient } from "@tanstack/react-query";

export async function refreshMemos(client: QueryClient): Promise<void> {
  await Promise.all(
    ["list", "batch", "figures", "record", "notes", "summary"].map((part) =>
      client.invalidateQueries({ queryKey: ["memos", part] }),
    ),
  );
}
