import { expect, test } from "@playwright/test";

import {
  ParticipantResponse,
  ParticipantNameRequest,
} from "../src/api/generated/schemas/index.ts";
import { submissionTestUser } from "../src/test/submission-fixtures.ts";
import { expectNoAxeViolations } from "./support/axe.ts";
import { capturePageErrors } from "./support/page-errors.ts";

const ledger = { id: "11111111-1111-4111-8111-111111111111", name: "Personal" };
const other = {
  id: "66666666-6666-4666-8666-666666666666",
  name: "Other Ledger",
};
const person = ParticipantResponse.parse({
  id: "22222222-2222-4222-8222-222222222222",
  ledgerId: ledger.id,
  name: "Alex",
  status: "active",
});

test("Participant lifecycle preserves identity with keyboard, focus and axe at desktop widths", async ({
  page,
}) => {
  const errors = capturePageErrors(page);
  let items: ParticipantResponse[] = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    let body: unknown;
    let status = 200;
    if (url.pathname === "/api/me") body = submissionTestUser;
    else if (url.pathname === "/api/finance/ledgers") body = [ledger, other];
    else if (url.pathname === `/api/finance/ledgers/${other.id}/participants`)
      body = [];
    else if (
      url.pathname === `/api/finance/ledgers/${ledger.id}/participants`
    ) {
      if (method === "POST") {
        const data = ParticipantNameRequest.parse(
          route.request().postDataJSON(),
        );
        expect(data).toEqual({ name: "Alex" });
        items = [{ ...person, name: data.name }];
        body = items[0];
        status = 201;
      } else body = items;
    } else if (
      url.pathname ===
      `/api/finance/ledgers/${ledger.id}/participants/${person.id}`
    ) {
      if (method === "PATCH") {
        const data = ParticipantNameRequest.parse(
          route.request().postDataJSON(),
        );
        items = items.map((item) => ({ ...item, name: data.name }));
      }
      body = items[0];
    } else if (
      url.pathname ===
      `/api/finance/ledgers/${ledger.id}/participants/${person.id}/archive`
    ) {
      expect(method).toBe("POST");
      items = items.map((item) => ({ ...item, status: "archived" }));
      body = items[0];
    } else throw new Error(`Unexpected API request: ${method} ${url.pathname}`);
    await route.fulfill({ status, json: body });
  });
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(`/finance/participants?ledger=${ledger.id}`);
  await expect(page.getByText("No Participants yet")).toBeVisible();
  await expectNoAxeViolations(page);
  const create = page.getByRole("button", {
    name: "Create participant",
    exact: true,
  });
  await create.focus();
  await page.keyboard.press("Enter");
  let name = page.getByRole("textbox", { name: "Name", exact: true });
  await expect(name).toBeFocused();
  await name.fill("  Alex  ");
  await expectNoAxeViolations(page);
  await name.press("Enter");
  await expect(page.getByText("Alex created.")).toBeVisible();
  await expect(create).toBeFocused();
  const inspect = page.getByRole("button", {
    name: "Inspect Alex",
    exact: true,
  });
  await inspect.focus();
  await page.keyboard.press("Enter");
  const detail = page.getByRole("dialog", {
    name: "Participant details",
    exact: true,
  });
  await expect(detail.getByText(person.id, { exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
  await detail
    .getByRole("button", { name: "Rename participant", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  name = page.getByRole("textbox", { name: "Name", exact: true });
  await expect(name).toBeFocused();
  await name.fill("Alex Chen");
  await name.press("Enter");
  await expect(detail.getByRole("status")).toHaveText("Alex Chen renamed.");
  await expect(
    detail.getByRole("button", { name: "Rename participant", exact: true }),
  ).toBeFocused();
  await detail
    .getByRole("button", { name: "Archive participant", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  const confirm = page.getByRole("alertdialog", {
    name: "Archive Participant?",
    exact: true,
  });
  await expect(
    confirm.getByRole("button", { name: "Cancel", exact: true }),
  ).toBeFocused();
  await expectNoAxeViolations(page);
  await page.keyboard.press("Tab");
  await expect(
    confirm.getByRole("button", { name: "Archive participant", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(detail.getByText("Archived", { exact: true })).toBeVisible();
  await expect(detail.getByText(person.id, { exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
  // Archived identities retain the same editable display name and stable UUID.
  await detail
    .getByRole("button", { name: "Rename participant", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Alex archived");
  await page.getByRole("button", { name: "Save name", exact: true }).click();
  await expect(detail.getByRole("status")).toHaveText("Alex archived renamed.");
  await detail
    .getByRole("button", { name: "Close details", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Inspect Alex archived", exact: true }),
  ).toBeFocused();
  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(
      page.getByRole("link", { name: "Participants", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await expectNoAxeViolations(page);
  }
  await page.getByRole("button", { name: "Personal", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "Other Ledger", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(other.id));
  await expect(page.getByText("No Participants yet")).toBeVisible();
  await expect(page.getByText("Alex archived", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("duplicate long names remain distinguishable and fit the constrained desktop", async ({
  page,
}) => {
  const errors = capturePageErrors(page);
  const name = "W".repeat(100);
  const items = [
    { ...person, name },
    {
      ...person,
      id: "33333333-3333-4333-8333-333333333333",
      name,
      status: "archived",
    },
  ];
  await page.route("**/api/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/api/me")
      return route.fulfill({ json: submissionTestUser });
    if (pathname === "/api/finance/ledgers")
      return route.fulfill({ json: [ledger] });
    if (pathname.endsWith(`/participants/${person.id}`))
      return route.fulfill({ json: items[0] });
    if (pathname.endsWith("/participants"))
      return route.fulfill({ json: items });
    throw new Error(`Unexpected API request ${pathname}`);
  });
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(`/finance/participants?ledger=${ledger.id}`);
  await page
    .getByRole("button", {
      name: `Inspect ${name}, Participant ID ${person.id}`,
      exact: true,
    })
    .click();
  const detail = page.getByRole("dialog", {
    name: "Participant details",
    exact: true,
  });
  await detail
    .getByRole("button", { name: "Archive participant", exact: true })
    .click();
  const confirm = page.getByRole("alertdialog", {
    name: "Archive Participant?",
    exact: true,
  });
  await expect(confirm).toBeVisible();
  expect(
    await confirm.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await expectNoAxeViolations(page);
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await detail
    .getByRole("button", { name: "Close details", exact: true })
    .click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
