import { expect, type Page } from "@playwright/test";

export type BrowserErrorDetails = {
  consoleErrors: Array<{ location: string; message: string }>;
  pageErrors: string[];
};

export function capturePageErrors(
  page: Page,
  { ignoreConflict = false }: { ignoreConflict?: boolean } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      ignoreConflict &&
      message.text() ===
        "Failed to load resource: the server responded with a status of 409 (Conflict)"
    )
      return;
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

export function collectBrowserErrorDetails(page: Page): BrowserErrorDetails {
  const errors: BrowserErrorDetails = { consoleErrors: [], pageErrors: [] };
  page.on("pageerror", (error) => errors.pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error")
      errors.consoleErrors.push({
        location: message.location().url,
        message: message.text(),
      });
  });
  return errors;
}

export function expectNoBrowserErrorDetails(errors: BrowserErrorDetails) {
  expect(errors.pageErrors).toEqual([]);
  expect(errors.consoleErrors).toEqual([]);
}
