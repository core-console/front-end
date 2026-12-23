import { afterEach, describe, expect, it, vi } from "vitest";

type E2EQueryClientWindow = Window & {
  __CORE_CONSOLE_E2E_FAST_RETRY__?: boolean;
};

const setFastRetryFlag = (value: boolean | undefined) => {
  const target = window as E2EQueryClientWindow;
  if (value === undefined) delete target.__CORE_CONSOLE_E2E_FAST_RETRY__;
  else target.__CORE_CONSOLE_E2E_FAST_RETRY__ = value;
};

describe("queryClient", () => {
  afterEach(() => {
    setFastRetryFlag(undefined);
    vi.resetModules();
  });

  it("retains TanStack Query retry defaults outside E2E fast-retry mode", async () => {
    vi.resetModules();
    const { queryClient } = await import("@/app/query-client");

    expect(queryClient.getDefaultOptions()).toEqual({});
  });

  it("only sets zero retry delay when the E2E fast-retry flag is set before boot", async () => {
    setFastRetryFlag(true);
    vi.resetModules();
    const { queryClient } = await import("@/app/query-client");

    expect(queryClient.getDefaultOptions()).toEqual({
      queries: { retryDelay: 0 },
    });
  });

  it("ignores a non-true E2E fast-retry flag", async () => {
    setFastRetryFlag(false);
    vi.resetModules();
    const { queryClient } = await import("@/app/query-client");

    expect(queryClient.getDefaultOptions()).toEqual({});
  });
});
