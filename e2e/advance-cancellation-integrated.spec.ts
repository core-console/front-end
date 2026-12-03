import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { writeRecords } from "./support/submission-journal.ts";

const backend = process.env.FINANCE_ADVANCE_CANCELLATION_TEST_BACKEND;
test.skip(!backend, "Requires the real Backend on guarded PostgreSQL.");
const money = (amount: string) => ({ amount, currency: "CNY" });

async function finance(request: APIRequestContext) {
  expect(backend).toBe("http://127.0.0.1:8301");
  const read = async (path: string) => {
    const response = await request.get(`${backend}${path}`);
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  const owner = (await read("/api/me")).id as string;
  let original: { submissionId: string; body: object } | undefined;
  const create = async (
    path: string,
    data: object,
    preview = false,
    version = "1",
  ) => {
    let body = data;
    if (preview) {
      const response = await request.post(`${backend}${path}/preview`, {
        data,
      });
      expect(response.status(), await response.text()).toBe(200);
      body = { ...data, previewToken: (await response.json()).previewToken };
    }
    const submissionId = randomUUID();
    if (path.endsWith("/advances")) original = { submissionId, body };
    const response = await request.post(`${backend}${path}`, {
      data: body,
      headers: {
        "Idempotency-Key": submissionId,
        "Finance-Command-Version": version,
        "Finance-Submission-Owner": owner,
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()).outcome.resource.id as string;
  };
  const ledger = await create("/api/finance/ledgers", {
    name: `Cancellation ${randomUUID()}`,
  });
  const base = `/api/finance/ledgers/${ledger}`;
  const cash = await create(`${base}/accounts`, {
    name: "Funding cash",
    nature: "asset",
    currency: "CNY",
    openingBalance: money("100.00"),
    trackingStartDate: "2026-10-01",
  });
  const participantResponse = await request.post(
    `${backend}${base}/participants`,
    {
      data: { name: "Alex" },
    },
  );
  expect(participantResponse.status(), await participantResponse.text()).toBe(
    201,
  );
  const participant = (await participantResponse.json()).id as string;
  const advance = (amount: string, transactionDate: string) =>
    create(
      `${base}/advances`,
      {
        participantId: participant,
        fundingAccountId: cash,
        transactionDate,
        amount: money(amount),
        ownerShare: money("0.00"),
        participantShare: money(amount),
      },
      true,
    );
  return {
    read,
    create,
    ledger,
    base,
    cash,
    participant,
    owner,
    advance,
    originalSubmission: () => original,
  };
}

test("cancels an Advance after a fresh preview and recovers a committed response after reload", async ({
  page,
  context,
  request,
}) => {
  const {
    read,
    create,
    ledger,
    base,
    cash,
    participant,
    owner,
    advance: createAdvance,
    originalSubmission,
  } = await finance(request);
  const advance = await createAdvance("100.00", "2026-10-20");
  const source = `${base}/advances/${advance}`;

  const errors: string[] = [];
  const submitted: string[] = [];
  let stale = false;
  let dropped = false;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (
      stale &&
      message.location().url.endsWith("/advance-corrections") &&
      message.text() ===
        "Failed to load resource: the server responded with a status of 409 (Conflict)"
    )
      return;
    errors.push(message.text());
  });

  let receiptId: string;
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: `${backend}${url.pathname}${url.search}`,
    });
    if (
      route.request().method() === "POST" &&
      url.pathname.endsWith("/advance-corrections")
    ) {
      const headers = route.request().headers();
      expect(headers["finance-command-version"]).toBe("4");
      expect(route.request().postDataJSON()).toMatchObject({
        advanceId: advance,
        kind: "cancel",
      });
      submitted.push(headers["idempotency-key"]!);
      if (response.status() === 409) stale = true;
      if (response.status() === 201) {
        expect((await read(source)).cancelled).toBe(true);
        expect(await read(`${source}/corrections`)).toHaveLength(1);
        expect(
          (await read(`${base}/settlements/${receiptId}`)).creditOrigin
            .available,
        ).toEqual(money("60.00"));
        dropped = true;
        await route.fulfill({ status: 201, json: {} });
        return;
      }
    }
    await route.fulfill({ response });
  });

  await page.goto(
    `/finance/advances?ledger=${ledger}&participant_id=${participant}&advance_id=${advance}`,
  );
  const button = page.getByRole("button", {
    name: "Cancel Advance",
    exact: true,
  });
  await expect(button).toBeEnabled();
  await button.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Cancel Advance" });
  const reason = dialog.getByRole("textbox", { name: "Reason", exact: true });
  const preview = dialog.getByRole("button", { name: "Preview cancellation" });
  const confirm = dialog.getByRole("button", { name: "Confirm cancellation" });
  await expect(reason).toBeFocused();
  await preview.click();
  await expect(
    dialog.getByText("Enter a reason of 1 to 500 characters."),
  ).toBeVisible();
  await reason.fill("Duplicate purchase");
  await preview.click();
  await expect(confirm).toBeFocused();
  await expect(
    dialog.getByRole("region", { name: "After correction facts" }),
  ).toContainText("0.00 CNY");

  receiptId = await create(
    `${base}/settlements`,
    {
      participantId: participant,
      receivingAccountId: cash,
      transactionDate: "2026-10-22",
      amount: money("60.00"),
    },
    true,
  );
  await page.keyboard.press("Enter");
  await expect(reason).toHaveValue("Duplicate purchase");
  await expect(confirm).toHaveCount(0);
  await expect(dialog.getByText(/Refresh the complete preview/)).toBeVisible();
  await preview.click();
  await expect(confirm).toBeFocused();
  await expect(
    dialog.getByRole("region", { name: "Released cash and credit origins" }),
  ).toContainText("60.00 CNY");
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);

  await page.keyboard.press("Enter");
  await expect(
    dialog.getByText(/The original command is retained/),
  ).toBeVisible();
  await expect.poll(() => dropped).toBe(true);
  const original = originalSubmission();
  expect(original).toBeDefined();
  await writeRecords(page, [
    {
      ...original,
      apiBaseUrl: "http://127.0.0.1:4173/api",
      ownerId: owner,
      endpoint: `/finance/ledgers/${ledger}/advances`,
      operation: "createFinanceAdvance",
      workflow: "advance",
      targetLedgerId: ledger,
      commandVersion: "1",
      localSchemaVersion: 1,
      preparedAt: new Date().toISOString(),
      state: "unresolved",
      integrityBlocked: false,
    },
  ]);
  await page.reload();
  await expect(
    page.getByText("Advance cancelled", { exact: true }),
  ).toBeVisible();
  const result = page.getByRole("status", {
    name: /Advance cancellation created/,
  });
  await expect(
    result.getByRole("link", { name: "Open Advance cancellation history" }),
  ).toBeVisible();
  const originalOutcome = page.getByRole("status", {
    name: /^Advance created/,
  });
  await expect(
    originalOutcome.getByRole("link", { name: /Open Advance/ }),
  ).toBeVisible();
  await expect(originalOutcome).not.toContainText("could not refresh");
  const history = page.getByRole("region", {
    name: "Advance Correction history",
  });
  await expect(history).toContainText("Revision 1");
  await expect(history).toContainText("100.00 CNY");
  await expect(history).toContainText("Duplicate purchase");
  await expect(button).toHaveCount(0);
  expect(new Set(submitted).size).toBe(2);
  expect(errors).toEqual([]);
});

test("acceptance: cancel after a confirmed increase in Forgiveness", async ({
  page,
  context,
  request,
}) => {
  const { read, create, ledger, base, cash, participant, advance } =
    await finance(request);
  const first = await advance("40.00", "2026-10-20");
  const second = await advance("20.00", "2026-10-21");
  const secondSource = `${base}/advances/${second}`;
  const firstObligation = (await read(`${base}/advances/${first}`)).obligation
    .id;
  const secondObligation = (await read(secondSource)).obligation.id;
  const settlement = await create(
    `${base}/settlements`,
    {
      kind: "combined",
      participantId: participant,
      receivingAccountId: cash,
      transactionDate: "2026-10-22",
      selectedObligationIds: [firstObligation, secondObligation],
      amount: money("30.00"),
      forgivenessAmount: money("5.00"),
      reason: "Original Forgiveness",
    },
    true,
    "6",
  );
  await create(
    `${base}/settlement-corrections`,
    {
      settlementId: settlement,
      amount: money("30.00"),
      forgivenessAmount: money("20.00"),
      excessDisposition: "none",
      categoryId: null,
      reason: "Correct the original Forgiveness",
    },
    true,
    "2",
  );
  const settlementPath = `${base}/settlements/${settlement}`;
  const before = await read(settlementPath);
  expect(before.allocations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "forgiveness",
        obligationId: firstObligation,
        effectiveForgiven: money("10.00"),
      }),
      expect.objectContaining({
        kind: "forgiveness",
        obligationId: secondObligation,
        effectiveForgiven: money("10.00"),
      }),
    ]),
  );

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({
        url: `${backend}${url.pathname}${url.search}`,
      }),
    });
  });
  await page.goto(`/finance/advances?ledger=${ledger}&advance_id=${second}`);
  await page
    .getByRole("button", { name: "Cancel Advance", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Cancel Advance" });
  await dialog
    .getByLabel("Reason", { exact: true })
    .fill("Duplicate second Advance");
  const responsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/advance-corrections/preview") &&
      response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  const preview = await response.json();
  expect(preview.forgivenessRestatements).toEqual([
    expect.objectContaining({
      obligationId: secondObligation,
      originalForgiven: money("0.00"),
      forgivenBefore: money("10.00"),
      forgivenAfter: money("0.00"),
    }),
  ]);
  const forgiveness = dialog.getByRole("region", {
    name: "Forgiveness Expense restatements",
  });
  await expect(forgiveness).toContainText("10.00 CNY → 0.00 CNY");
  await expect(forgiveness).toContainText("Originally forgiven 0.00 CNY");
  await dialog.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(
    page.getByText("Advance cancelled", { exact: true }),
  ).toBeVisible();
  const history = page.getByRole("region", {
    name: "Advance Correction history",
  });
  await expect(history).toContainText("Originally forgiven 0.00 CNY");
  const after = await read(settlementPath);
  expect(
    after.allocations.filter(
      (row: { obligationId: string }) => row.obligationId !== secondObligation,
    ),
  ).toEqual(
    before.allocations.filter(
      (row: { obligationId: string }) => row.obligationId !== secondObligation,
    ),
  );
  expect(after.allocations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        kind: "forgiveness",
        obligationId: secondObligation,
        forgiven: money("0.00"),
        effectiveForgiven: money("0.00"),
      }),
    ]),
  );
  expect(errors).toEqual([]);
});

test("acceptance: keep confirmed cancellation and history when source refresh fails", async ({
  page,
  context,
  request,
}) => {
  const { read, ledger, base, advance } = await finance(request);
  const id = await advance("100.00", "2026-10-20");
  const source = `${base}/advances/${id}`;
  let failSource = false;
  let failedSourceReads = 0;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (
      failedSourceReads > 0 &&
      new URL(message.location().url || backend!).pathname === source &&
      message.text() ===
        "Failed to load resource: the server responded with a status of 503 (Service Unavailable)"
    )
      return;
    errors.push(message.text());
  });
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (
      failSource &&
      url.pathname === source &&
      route.request().method() === "GET"
    ) {
      failedSourceReads++;
      await route.fulfill({
        status: 503,
        contentType: "application/problem+json",
        json: {
          title: "Service Unavailable",
          status: 503,
          detail: "Advance detail temporarily unavailable.",
        },
      });
      return;
    }
    const response = await route.fetch({
      url: `${backend}${url.pathname}${url.search}`,
    });
    if (
      route.request().method() === "POST" &&
      url.pathname.endsWith("/advance-corrections")
    ) {
      expect(response.status(), await response.text()).toBe(201);
      expect((await read(source)).cancelled).toBe(true);
      failSource = true;
    }
    await route.fulfill({ response });
  });

  await page.goto(`/finance/advances?ledger=${ledger}&advance_id=${id}`);
  const detail = page.getByRole("region", { name: "Confirmed Advance source" });
  await expect(
    detail.getByText("Total funding", { exact: true }),
  ).toBeVisible();
  await detail
    .getByRole("button", { name: "Cancel Advance", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Cancel Advance" });
  await dialog
    .getByLabel("Reason", { exact: true })
    .fill("Duplicate confirmed entry");
  await dialog.getByRole("button", { name: "Preview cancellation" }).click();
  await dialog.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect.poll(() => failedSourceReads).toBeGreaterThan(0);
  const status = detail.getByText("Advance cancelled", { exact: true });
  const actions = detail.getByRole("button", {
    name: /^(Cancel Advance|Correct Advance(?: date)?|Correct debtor attribution)$/,
  });
  const history = detail.getByRole("region", {
    name: "Advance Correction history",
  });
  const failure = detail
    .getByRole("alert")
    .filter({ hasText: "Advance source is unavailable" });
  await expect(status).toBeVisible();
  await expect(actions).toHaveCount(0);
  await expect(failure).toContainText("The cancellation is confirmed.", {
    timeout: 12_000,
  });
  const confirmed = page.getByRole("status", {
    name: /Advance cancellation created/,
  });
  await expect(
    confirmed.getByRole("link", { name: "Open Advance cancellation history" }),
  ).toBeVisible();
  await confirmed.getByRole("button", { name: "Acknowledge outcome" }).click();
  await expect(confirmed).toHaveCount(0);

  const readsBeforeReload = failedSourceReads;
  await page.reload();
  await expect.poll(() => failedSourceReads).toBeGreaterThan(readsBeforeReload);
  await expect(failure).toContainText("The cancellation is confirmed.", {
    timeout: 12_000,
  });
  await expect(status).toBeVisible();
  await expect(actions).toHaveCount(0);
  await expect(detail.getByText("Total funding", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    history.getByRole("heading", { name: /Revision 1 · Advance cancellation/ }),
  ).toBeVisible();
  await expect(history).toContainText("Duplicate confirmed entry");

  failSource = false;
  await failure.getByRole("button", { name: "Retry source" }).click();
  await expect(failure).toHaveCount(0);
  await expect(
    detail.getByText("Total funding", { exact: true }),
  ).toBeVisible();
  await expect(status).toBeVisible();
  await expect(actions).toHaveCount(0);
  expect(errors).toEqual([]);
});
