import {
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

export const e2eBaseURL = "http://127.0.0.1:4173";

export async function createFreshPage(browser: Browser) {
  const baseURL = test.info().project.use.baseURL;
  if (!baseURL) throw new Error("Expected configured baseURL");
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  return { context, page };
}

export async function withFreshContext(
  browser: Browser,
  testInfo: TestInfo,
  run: (page: Page, context: BrowserContext) => Promise<void>,
) {
  const baseURL = testInfo.project.use.baseURL;
  if (!baseURL) throw new Error("Playwright baseURL is required");
  const context = await browser.newContext({ baseURL });
  try {
    await run(await context.newPage(), context);
  } finally {
    await context.close();
  }
}

export async function withIsolatedPage(
  browser: Browser,
  run: (page: Page, context: BrowserContext) => Promise<void>,
) {
  const context = await browser.newContext({ baseURL: e2eBaseURL });
  try {
    const page = await context.newPage();
    await run(page, context);
  } finally {
    await context.close();
  }
}
