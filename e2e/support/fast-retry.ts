import type { Page } from "@playwright/test";

// Opts the app's QueryClient into zero-delay retry backoff for tests that
// intentionally exhaust the default retries. Retry count, request order and
// all other TanStack Query defaults stay unchanged; production never sets this.
export async function enableFastQueryRetries(page: Page) {
  await page.addInitScript(() => {
    Object.assign(window, { __CORE_CONSOLE_E2E_FAST_RETRY__: true });
  });
}
