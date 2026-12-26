// Author: Brijesh Dave <https://github.com/brijeshdave>
// Application root: providers (query cache, theme) wrapped in an error boundary
// that reports render failures into the server log pipeline, then the router.
import { ERROR_CODES } from "@reportly/shared";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { Suspense, useState } from "react";

import { ErrorBoundary } from "@/components/error-boundary.js";
import { ThemeProvider } from "@/components/theme-provider.js";
import { queryKeys } from "@/lib/queries.js";
import { createAppRouter } from "@/routes/router.js";
import { ApiError } from "@/services/http.js";

function createQueryClient(): QueryClient {
  // A refusal is the first this screen hears of maintenance starting: ask at once.
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.code === ERROR_CODES.MAINTENANCE) {
      void client.invalidateQueries({ queryKey: queryKeys.maintenance });
    }
  };
  const client = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        // The API is the source of truth; don't hammer it on every focus change.
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });
  return client;
}

export function App() {
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(() => createAppRouter(queryClient));

  return (
    <ErrorBoundary boundary="app">
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <Suspense fallback={null}>
            <RouterProvider router={router} />
          </Suspense>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
