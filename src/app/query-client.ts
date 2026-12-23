import { QueryClient } from "@tanstack/react-query";

type E2EQueryClientWindow = Window & {
  __CORE_CONSOLE_E2E_FAST_RETRY__?: boolean;
};

// Keep TanStack Query defaults until real API behavior justifies
// local or global overrides. Intentionally failing E2E tests can opt into
// zero-delay retries before boot; retry count and every other default stay
// unchanged, and production never sets the flag.
export const queryClient =
  typeof window !== "undefined" &&
  (window as E2EQueryClientWindow).__CORE_CONSOLE_E2E_FAST_RETRY__ === true
    ? new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
    : new QueryClient();
