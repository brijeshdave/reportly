// Author: Brijesh Dave <https://github.com/brijeshdave>
// A span ends on the company's today, whatever the date on this computer.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { useSpan } from "@/components/span-filter.js";
import { sessionQuery } from "@/lib/queries.js";

afterEach(() => vi.useRealTimers());

it.each([
  ["Pacific/Kiritimati", "2026-12-25", "2026-11-26"],
  ["Pacific/Pago_Pago", "2026-12-24", "2026-11-25"],
])("covers the thirty days ending today in %s", (timeZone, to, from) => {
  vi.useFakeTimers({ now: new Date("2026-12-25T05:00:00Z"), toFake: ["Date"] });
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(sessionQuery.queryKey, { timeZone } as never);
  const { result } = renderHook(() => useSpan(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  expect(result.current).toMatchObject({ from, to });
});
