import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

const accessibilityTags = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22aa",
] as const;

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;

export const collectBrowserErrors = (page: Page) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const consoleErrorLocations: string[] = [];

  page.on("pageerror", (error) => {
    pageErrors.push(error.stack ?? error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
      consoleErrorLocations.push(message.location().url);
    }
  });

  return { consoleErrorLocations, consoleErrors, pageErrors };
};

export const expectNoBrowserErrors = (
  errors: ReturnType<typeof collectBrowserErrors>,
) => {
  expect(errors.pageErrors, "unexpected page errors").toEqual([]);
  expect(errors.consoleErrors, "unexpected console errors").toEqual([]);
};

export const expectLanguage = async (
  surface: Locator,
  language: "en" | "zh-CN",
) => {
  await expect(surface).toBeVisible();
  await expect
    .poll(() =>
      surface.evaluate((element) =>
        element.closest("[lang]")?.getAttribute("lang"),
      ),
    )
    .toBe(language);
};

export const expectEntirelyVisibleAndUnobscured = async (
  target: Locator,
  viewport: { width: number; height: number },
) => {
  const box = await target.boundingBox();
  expect(box, "target has measurable bounds").not.toBeNull();
  expect(
    box!.x,
    "target starts inside the viewport horizontally",
  ).toBeGreaterThanOrEqual(0);
  expect(
    box!.y,
    "target starts inside the viewport vertically",
  ).toBeGreaterThanOrEqual(0);
  expect(
    box!.x + box!.width,
    "target ends inside the viewport horizontally",
  ).toBeLessThanOrEqual(viewport.width);
  expect(
    box!.y + box!.height,
    "target ends inside the viewport vertically",
  ).toBeLessThanOrEqual(viewport.height);

  const inset = Math.min(8, box!.width / 4, box!.height / 4);
  const points = [
    { x: box!.x + inset, y: box!.y + inset },
    { x: box!.x + box!.width - inset, y: box!.y + inset },
    { x: box!.x + inset, y: box!.y + box!.height - inset },
    { x: box!.x + box!.width - inset, y: box!.y + box!.height - inset },
    { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
  ];
  for (const point of points) {
    expect(
      await target.evaluate((element, { x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return hit === element || element.contains(hit);
      }, point),
      `target is unobscured at ${Math.round(point.x)},${Math.round(point.y)}`,
    ).toBe(true);
  }
};

const formatAxeViolations = (violations: AxeResults["violations"]) =>
  violations
    .map(({ help, id, impact, nodes }) => {
      const targets = nodes
        .map(({ target }) => `  target: ${target.join(" > ")}`)
        .join("\n");

      return `- ${id} [${impact ?? "unknown"}]: ${help}\n${targets}`;
    })
    .join("\n");

export const expectNoAccessibilityViolations = async (
  page: Page,
  surface: Locator,
  testInfo: TestInfo,
) => {
  await surface.waitFor({ state: "visible" });
  await page.locator("body").evaluate(async (element) => {
    await Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation: { finished: Promise<unknown> }) =>
          animation.finished.catch(() => undefined),
        ),
    );
  });

  const results = await new AxeBuilder({ page })
    .withTags([...accessibilityTags])
    .analyze();

  if (results.violations.length === 0) {
    return;
  }

  await testInfo.attach("axe-results", {
    body: JSON.stringify(results, null, 2),
    contentType: "application/json",
  });
  expect(
    results.violations.length,
    `axe accessibility violations:\n${formatAxeViolations(results.violations)}`,
  ).toBe(0);
};
