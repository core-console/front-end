import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const accessibilityTags = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

export async function waitForAnimations(page: Page) {
  await page.locator("body").evaluate(async (body) => {
    await Promise.all(
      body
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
}

export async function analyzeAccessibility(page: Page) {
  return new AxeBuilder({ page }).withTags([...accessibilityTags]).analyze();
}

export async function expectNoAxeViolations(page: Page) {
  await waitForAnimations(page);
  expect((await analyzeAccessibility(page)).violations).toEqual([]);
}
