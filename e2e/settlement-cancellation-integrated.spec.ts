import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { randomUUID } from "node:crypto";

const backend = process.env.FINANCE_SETTLEMENT_CANCELLATION_TEST_BACKEND;
test.skip(!backend, "Requires the real Backend on guarded PostgreSQL.");

const money = (amount: string) => ({ amount, currency: "CNY" });

async function setup(request: APIRequestContext) {
  expect(backend).toBe("http://127.0.0.1:8301");
  const read = async (path: string) => {
    const response = await request.get(`${backend}${path}`);
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const owner = (await read("/api/me")).id as string;
  const create = async (
    path: string,
    draft: object,
    version = "1",
    requiresPreview = false,
  ) => {
    let data = draft;
    if (requiresPreview) {
      const preview = await request.post(`${backend}${path}/preview`, { data });
      expect(preview.status(), await preview.text()).toBe(200);
      data = { ...draft, previewToken: (await preview.json()).previewToken };
    }
    const response = await request.post(`${backend}${path}`, {
      data,
      headers: {
        "Idempotency-Key": randomUUID(),
        "Finance-Command-Version": version,
        "Finance-Submission-Owner": owner,
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()).outcome.resource.id as string;
  };
  const ledger = await create("/api/finance/ledgers", {
    name: `Settlement cancellation ${randomUUID()}`,
  });
  const base = `/api/finance/ledgers/${ledger}`;
  const account = (name: string, amount: string) =>
    create(`${base}/accounts`, {
      name,
      nature: "asset",
      currency: "CNY",
      openingBalance: money(amount),
      trackingStartDate: "2026-10-01",
    });
  const funding = await account("Funding", "500.00");
  const receiving = await account("Receiving", "1000.00");
  const paying = await account("Paying", "500.00");
  const participantResponse = await request.post(
    `${backend}${base}/participants`,
    { data: { name: "Alex" } },
  );
  expect(participantResponse.status(), await participantResponse.text()).toBe(
    201,
  );
  const participantId = (await participantResponse.json()).id as string;
  const advance = async (amount: string, transactionDate = "2026-10-20") => {
    const id = await create(
      `${base}/advances`,
      {
        participantId,
        fundingAccountId: funding,
        transactionDate,
        amount: money(amount),
        ownerShare: money("0.00"),
        participantShare: money(amount),
      },
      "1",
      true,
    );
    return (await read(`${base}/advances/${id}`)).obligation.id as string;
  };
  const receipt = (amount: string) =>
    create(
      `${base}/settlements`,
      {
        participantId,
        receivingAccountId: receiving,
        transactionDate: "2026-10-22",
        amount: money(amount),
        excessDisposition: "retainCredit",
      },
      "2",
      true,
    );
  const apply = (amount: string, selectedObligationIds: string[]) =>
    create(
      `${base}/settlements`,
      {
        kind: "creditApplication",
        participantId,
        transactionDate: "2026-10-27",
        amount: money(amount),
        selectedObligationIds,
      },
      "7",
      true,
    );
  const returned = (amount: string) =>
    create(
      `${base}/settlements`,
      {
        kind: "creditReturn",
        participantId,
        payingAccountId: paying,
        transactionDate: "2026-10-29",
        amount: money(amount),
      },
      "8",
      true,
    );
  const path = (settlementId: string) => `${base}/settlements/${settlementId}`;
  const ownerPage = (id: string) =>
    `/finance/repayments?ledger=${ledger}&participant_id=${participantId}&settlement_id=${id}`;
  return {
    base,
    create,
    read,
    advance,
    receipt,
    apply,
    returned,
    path,
    ownerPage,
    paying,
    receiving,
    participantId,
  };
}

function watchBrowser(
  page: Page,
  expected: (url: string, message: string) => boolean = () => false,
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !expected(message.location().url, message.text())
    )
      errors.push(message.text());
  });
  return errors;
}

async function axe(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(result.violations).toEqual([]);
}

test("reconfirms a stale receipt cancellation and recovers the committed Correction", async ({
  page,
  context,
  request,
}) => {
  const f = await setup(request);
  await f.advance("40.00");
  const source = await f.receipt("70.00");
  const debt = await f.advance("50.00", "2026-10-23");
  const detail = f.path(source);
  const action = `${f.base}/settlement-corrections`;
  const keys: string[] = [];
  let conflict = false;
  let committedId: string | undefined;
  const errors = watchBrowser(
    page,
    (url, message) =>
      conflict && url.endsWith(action) && message.includes("409 (Conflict)"),
  );
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: `${backend}${url.pathname}${url.search}`,
    });
    if (route.request().method() === "POST" && url.pathname === action) {
      expect(route.request().headers()["finance-command-version"]).toBe("6");
      keys.push(route.request().headers()["idempotency-key"]!);
      if (response.status() === 409) conflict = true;
      if (response.status() === 201) {
        committedId = (await response.json()).outcome.resource.id;
        expect((await f.read(detail)).cancelled).toBe(true);
        expect((await f.read(`${detail}/corrections`))[0].id).toBe(committedId);
        await route.fulfill({ status: 201, json: {} });
        return;
      }
    }
    await route.fulfill({ response });
  });

  await page.goto(f.ownerPage(source));
  const button = page.getByRole("button", {
    name: "Cancel incorrect Settlement",
  });
  await expect(button).toBeEnabled();
  await button.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: "Cancel incorrect Settlement",
  });
  const reason = dialog.getByRole("textbox", { name: "Cancellation reason" });
  const consequence = dialog.getByRole("heading", {
    name: "Settlement cancellation preview",
  });
  const preview = dialog.getByRole("button", { name: "Preview cancellation" });
  const confirm = dialog.getByRole("button", {
    name: "Confirm Settlement cancellation",
  });
  await expect(reason).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await reason.fill("Duplicate receipt");
  await dialog
    .getByRole("checkbox", { name: /verified that the recorded cash receipt/ })
    .check();
  await preview.click();
  await expect(consequence).toBeFocused();

  await f.apply("20.00", [debt]);
  await confirm.focus();
  await page.keyboard.press("Enter");
  await expect(reason).toHaveValue("Duplicate receipt");
  await expect(confirm).toHaveCount(0);
  await expect(dialog.getByText(/request a fresh preview/)).toBeVisible();
  await expect(preview).toBeEnabled();
  await expect(reason).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("checkbox")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Close", exact: true }).first(),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(preview).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByRole("region", { name: "Credit Applications" }),
  ).toContainText("20.00 CNY");
  await axe(page);
  await confirm.focus();
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByText(/Resolve the original cancellation/),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Cancelled Settlement", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Settlement Correction history" }),
  ).toContainText(committedId!);
  await expect(
    page.getByRole("status", { name: /Settlement cancellation created/ }),
  ).toContainText("Settlement cancellation");
  await expect(button).toHaveCount(0);
  expect(new Set(keys).size).toBe(2);
  expect(errors).toEqual([]);
});

test("preserves an actual Return and retains a false Return cancellation after a failed detail refresh", async ({
  page,
  context,
  request,
}) => {
  const f = await setup(request);
  const x = await f.receipt("20.00");
  const y = await f.receipt("30.00");
  const actual = await f.returned("8.00");
  const falseReturn = await f.returned("17.00");
  const detail = f.path(falseReturn);
  const initialActual = await f.read(f.path(actual));
  let readFailure = false;
  const errors = watchBrowser(
    page,
    (url, message) =>
      readFailure &&
      url.endsWith(detail) &&
      message.includes("503 (Service Unavailable)"),
  );
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (readFailure && method === "GET" && url.pathname === detail) {
      await route.fulfill({
        status: 503,
        json: { code: "database_unavailable" },
      });
      return;
    }
    const response = await route.fetch({
      url: `${backend}${url.pathname}${url.search}`,
    });
    if (
      method === "POST" &&
      url.pathname.endsWith("/settlement-corrections") &&
      response.status() === 201
    ) {
      expect((await f.read(detail)).cancelled).toBe(true);
      readFailure = true;
    }
    await route.fulfill({ response });
  });

  const open = page.getByRole("button", {
    name: "Cancel incorrect Settlement",
  });
  const dialog = page.getByRole("dialog", {
    name: "Cancel incorrect Settlement",
  });
  await page.goto(f.ownerPage(x));
  await open.click();
  await dialog.getByRole("textbox").fill("Receipt with an actual Return");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  await expect(
    dialog.getByText(/cannot cover its actual Credit Returns/),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Confirm Settlement cancellation" }),
  ).toHaveCount(0);
  await axe(page);

  await page.goto(f.ownerPage(falseReturn));
  await open.click();
  await dialog.getByRole("textbox").fill("Duplicate Return record");
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  await expect(
    dialog.getByText(/actual or unverified cash outflow/),
  ).toBeVisible();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  const returns = dialog.getByRole("region", { name: "Credit Returns" });
  await expect(returns).toContainText("8.00 CNY");
  await expect(returns).toContainText("0.00 CNY");
  await dialog
    .getByRole("button", { name: "Confirm Settlement cancellation" })
    .click();
  const status = page.getByRole("heading", {
    name: "Cancelled Settlement",
    exact: true,
  });
  await expect(status).toBeFocused();
  await expect(
    page.getByText(
      "Cancellation is confirmed. The Settlement detail could not refresh.",
    ),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("region", { name: "Settlement Correction history" }),
  ).toContainText("Duplicate Return record");
  await expect(open).toHaveCount(0);
  const outcome = page.getByRole("status", {
    name: /Settlement cancellation created/,
  });
  await outcome.getByRole("button", { name: "Acknowledge outcome" }).click();
  await expect(outcome).toHaveCount(0);
  await page.reload();
  await expect(status).toBeVisible();
  await expect(
    page.getByText(
      "Cancellation is confirmed. The Settlement detail could not refresh.",
    ),
  ).toBeVisible({ timeout: 15_000 });
  const history = page.getByRole("region", {
    name: "Settlement Correction history",
  });
  const [stored] = await f.read(`${detail}/corrections`);
  await expect(history).toContainText(stored.id);
  await expect(open).toHaveCount(0);
  expect(await f.read(f.path(actual))).toEqual(initialActual);
  const credits = await f.read(
    `${f.base}/participants/${f.participantId}/credits`,
  );
  expect(credits).toEqual([
    expect.objectContaining({ settlementId: x, available: money("12.00") }),
    expect.objectContaining({ settlementId: y, available: money("30.00") }),
  ]);
  readFailure = false;
  await page.getByRole("button", { name: "Retry source" }).click();
  await expect(page.getByText("Effective Settlement amount")).toBeVisible();
  const fragments = page.getByRole("list", { name: "Recorded credit origins" });
  await expect(fragments).toContainText(
    "Recorded fragment 12.00 CNY · Effective fragment 0.00 CNY",
  );
  await expect(fragments).toContainText(
    "Recorded fragment 5.00 CNY · Effective fragment 0.00 CNY",
  );
  await expect(page.getByText(/Actual paying Account outflow/)).toHaveCount(0);
  const movements = history.getByRole("region", {
    name: "Linked Transactions",
  });
  await expect(
    movements.getByRole("columnheader", {
      name: "Effective Account movements",
    }),
  ).toBeVisible();
  await expect(
    movements.getByRole("row", { name: /Paying -12\.00 CNY.*Cancelled/ }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("keeps prior Corrections, multi-origin Applications, and a subsequent Return visible", async ({
  page,
  context,
  request,
}) => {
  const f = await setup(request);
  const x = await f.receipt("20.00");
  const y = await f.receipt("30.00");
  const a = await f.advance("100.00");
  const source = await f.create(
    `${f.base}/settlements`,
    {
      kind: "combined",
      participantId: f.participantId,
      receivingAccountId: f.receiving,
      transactionDate: "2026-10-22",
      selectedObligationIds: [a],
      amount: money("60.00"),
      forgivenessAmount: money("40.00"),
      reason: "Original Forgiveness",
    },
    "6",
    true,
  );
  const correction = await f.create(
    `${f.base}/settlement-corrections`,
    {
      settlementId: source,
      amount: money("60.00"),
      forgivenessAmount: money("25.00"),
      excessDisposition: "none",
      categoryId: null,
      reason: "Correct original forgiveness amount",
    },
    "2",
    true,
  );
  await f.create(
    `${f.base}/settlement-corrections`,
    {
      settlementId: source,
      correctedTransactionDate: "2026-10-24",
      reason: "Correct original date",
    },
    "5",
    true,
  );
  const b = await f.advance("50.00", "2026-10-23");
  const application = await f.apply("30.00", [a, b]);
  const returned = await f.returned("8.00");
  const errors = watchBrowser(page);
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({
        url: `${backend}${url.pathname}${url.search}`,
      }),
    });
  });
  await page.goto(f.ownerPage(source));
  await page
    .getByRole("button", { name: "Cancel incorrect Settlement" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Cancel incorrect Settlement",
  });
  await dialog.getByRole("textbox").fill("False combined Settlement");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  await expect(
    dialog.getByRole("region", { name: "Settlement composition" }),
  ).toContainText("40.00 CNY");
  await expect(
    dialog.getByRole("region", { name: "Reporting effects" }),
  ).toContainText("25.00 CNY");
  const applications = dialog.getByRole("region", {
    name: "Credit Applications",
  });
  await expect(applications).toContainText(application);
  await expect(applications).toContainText(x);
  await expect(applications).toContainText(y);
  await expect(
    dialog.getByRole("region", { name: "Credit Returns" }),
  ).toContainText(returned);
  await expect(
    dialog.getByRole("region", { name: "Affected Obligations" }),
  ).toContainText("85.00 CNY");
  await dialog
    .getByRole("button", { name: "Confirm Settlement cancellation" })
    .click();
  const history = page.getByRole("region", {
    name: "Settlement Correction history",
  });
  await expect(history).toContainText(correction);
  await expect(history).toContainText("Correct original date");
  await expect(history).toContainText("False combined Settlement");
  await expect(
    page.getByRole("button", { name: "Correct combined Settlement" }),
  ).toHaveCount(0);
  expect(
    (await f.read(`${f.base}/participants/${f.participantId}/positions`))[0],
  ).toMatchObject({
    outstandingReceivables: money("120.00"),
    availableCredits: money("12.00"),
  });
  await axe(page);
  expect(errors).toEqual([]);
});

test("previews standalone Forgiveness and its Expense without a cash assertion", async ({
  page,
  context,
  request,
}) => {
  const f = await setup(request);
  const obligation = await f.advance("100.00");
  const source = await f.create(
    `${f.base}/settlements`,
    {
      kind: "forgiveness",
      participantId: f.participantId,
      transactionDate: "2026-10-22",
      selectedObligationIds: [obligation],
      amount: money("35.00"),
      reason: "Record original Forgiveness",
    },
    "5",
    true,
  );
  const errors = watchBrowser(page);
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({
        url: `${backend}${url.pathname}${url.search}`,
      }),
    });
  });
  await page.goto(f.ownerPage(source));
  await page
    .getByRole("button", { name: "Cancel incorrect Settlement" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Cancel incorrect Settlement",
  });
  await dialog.getByRole("textbox").fill("False Forgiveness");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  const composition = dialog.getByRole("region", {
    name: "Settlement composition",
  });
  await expect(
    composition.getByRole("row", {
      name: "Forgiveness 35.00 CNY 35.00 CNY 0.00 CNY",
    }),
  ).toBeVisible();
  const reports = dialog.getByRole("region", { name: "Reporting effects" });
  await expect(
    reports.getByRole("row", { name: /^Expense 35\.00 CNY 0(?:\.00)? CNY$/ }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Confirm Settlement cancellation" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Cancelled Settlement", exact: true }),
  ).toBeVisible();
  expect(
    (await f.read(`${f.base}/participants/${f.participantId}/positions`))[0]
      .outstandingReceivables,
  ).toEqual(money("100.00"));
  expect(errors).toEqual([]);
});

test("shows recorded and effective surplus Income after cancellation", async ({
  page,
  context,
  request,
}) => {
  const f = await setup(request);
  await f.advance("100.00");
  const source = await f.create(
    `${f.base}/settlements`,
    {
      participantId: f.participantId,
      receivingAccountId: f.receiving,
      transactionDate: "2026-10-22",
      amount: money("102.00"),
      excessDisposition: "acceptIncome",
      categoryAllocations: [{ amount: money("2.00") }],
    },
    "3",
    true,
  );
  const errors = watchBrowser(page);
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({
        url: `${backend}${url.pathname}${url.search}`,
      }),
    });
  });
  await page.goto(f.ownerPage(source));
  await page
    .getByRole("button", { name: "Cancel incorrect Settlement" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Cancel incorrect Settlement",
  });
  await dialog.getByRole("textbox").fill("Receipt recorded in error");
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  await dialog
    .getByRole("button", { name: "Confirm Settlement cancellation" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Cancelled Settlement", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Recorded surplus Income", { exact: true }).locator(".."),
  ).toContainText("2.00 CNY");
  await expect(
    page.getByText("Effective surplus Income", { exact: true }).locator(".."),
  ).toContainText("0.00 CNY");
  await expect(page.getByText(/Accepted surplus increases Income/)).toHaveCount(
    0,
  );
  expect(errors).toEqual([]);
});

test("cancels a shared Application after one origin was reassigned and released", async ({
  page,
  context,
  request,
}) => {
  const f = await setup(request);
  const blair = await request.post(`${backend}${f.base}/participants`, {
    data: { name: "Blair" },
  });
  expect(blair.status()).toBe(201);
  const blairId = (await blair.json()).id as string;
  await f.advance("30.00");
  const x = await f.receipt("60.00");
  const y = await f.receipt("20.00");
  const debt = await f.advance("40.00", "2026-10-23");
  const source = await f.apply("40.00", [debt]);
  await f.create(
    `${f.base}/settlement-corrections`,
    {
      settlementId: x,
      amount: money("60.00"),
      correctedParticipantId: blairId,
      reason: "Blair made the original payment",
      excessDisposition: "retainCredit",
      categoryId: null,
    },
    "3",
    true,
  );
  const errors = watchBrowser(page);
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({
        url: `${backend}${url.pathname}${url.search}`,
      }),
    });
  });
  await page.goto(f.ownerPage(source));
  await page
    .getByRole("button", { name: "Cancel incorrect Settlement" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Cancel incorrect Settlement",
  });
  await dialog
    .getByRole("textbox")
    .fill("Cancel the remaining mistaken Application");
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  const fragments = dialog.getByRole("region", { name: "Credit Applications" });
  const [oldFragment, liveFragment] = [x, y].map((id) =>
    fragments.getByRole("row").filter({ hasText: id }),
  );
  await expect(oldFragment!.getByRole("cell").last()).toHaveText("0.00 CNY");
  await expect(oldFragment!.getByRole("cell").nth(3)).toHaveText("30.00 CNY");
  await expect(liveFragment!.getByRole("cell").nth(4)).toHaveText("10.00 CNY");
  await expect(liveFragment!.getByRole("cell").last()).toHaveText("0.00 CNY");
  await dialog
    .getByRole("button", { name: "Confirm Settlement cancellation" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Cancelled Settlement", exact: true }),
  ).toBeVisible();
  expect(
    (await f.read(`${f.base}/participants/${blairId}/credits`))[0],
  ).toMatchObject({
    settlementId: x,
    available: money("60.00"),
  });
  expect(
    (await f.read(`${f.base}/participants/${f.participantId}/credits`))[0],
  ).toMatchObject({
    settlementId: y,
    available: money("20.00"),
  });
  expect(errors).toEqual([]);
});
