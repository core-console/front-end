import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { seed, stored } from "./support/submission-journal.ts";

const backend = process.env.FINANCE_DATE_CORRECTION_TEST_BACKEND;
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
  const submit = async (path: string, data: object, version = "1") => {
    const response = await request.post(`${backend}${path}`, {
      data,
      headers: {
        "Idempotency-Key": randomUUID(),
        "Finance-Command-Version": version,
        "Finance-Submission-Owner": owner,
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    return response.json();
  };
  const create = async (path: string, data: object, version = "1") =>
    (await submit(path, data, version)).outcome.resource.id as string;
  const prepare = async (path: string, data: object) => {
    const preview = await request.post(`${backend}${path}/preview`, { data });
    expect(preview.status(), await preview.text()).toBe(200);
    return { ...data, previewToken: (await preview.json()).previewToken };
  };
  const confirm = async (path: string, data: object, version = "1") =>
    create(path, await prepare(path, data), version);

  const ledger = await create("/api/finance/ledgers", {
    name: `Date Correction ${randomUUID()}`,
  });
  const base = `/api/finance/ledgers/${ledger}`;
  const cash = await create(`${base}/accounts`, {
    name: "Cash",
    nature: "asset",
    currency: "CNY",
    openingBalance: money("100.00"),
    trackingStartDate: "2026-10-01",
  });
  const addParticipant = async (name: string) => {
    const created = await request.post(`${backend}${base}/participants`, {
      data: { name },
    });
    expect(created.status(), await created.text()).toBe(201);
    return (await created.json()).id as string;
  };
  const participant = await addParticipant("Alex");
  const advance = (amount: string, transactionDate: string) =>
    confirm(`${base}/advances`, {
      participantId: participant,
      fundingAccountId: cash,
      transactionDate,
      amount: money(amount),
      ownerShare: money("0.00"),
      participantShare: money(amount),
    });
  const repayment = (amount: string) => ({
    participantId: participant,
    receivingAccountId: cash,
    transactionDate: "2026-10-22",
    amount: money(amount),
  });
  const settle = (amount: string) =>
    confirm(`${base}/settlements`, repayment(amount));
  return {
    read,
    submit,
    prepare,
    confirm,
    owner,
    ledger,
    base,
    cash,
    participant,
    addParticipant,
    advance,
    settle,
    repayment,
  };
}

test("corrects both dates and recovers a Settlement confirmation after the response is lost", async ({
  page,
  context,
  request,
}) => {
  const { advance, settle, read, base, cash, ledger, participant } =
    await finance(request);
  const first = await advance("40.00", "2026-10-19");
  const second = await advance("60.00", "2026-10-20");
  const receipt = await settle("70.00");
  const receiptPath = `${base}/settlements/${receipt}`;

  const errors: string[] = [];
  const keys: string[] = [];
  let stale = 0;
  let loseResponse = false;
  let committedBeforeLoss = false;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (
      stale &&
      message.location().url.endsWith("/settlement-corrections") &&
      message.text() ===
        "Failed to load resource: the server responded with a status of 409 (Conflict)"
    )
      return;
    errors.push(message.text());
  });
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: `${backend}${url.pathname}${url.search}`,
    });
    if (
      route.request().method() === "POST" &&
      url.pathname.endsWith("/settlement-corrections")
    ) {
      expect(route.request().headers()["finance-command-version"]).toBe("5");
      keys.push(route.request().headers()["idempotency-key"]!);
      if (response.status() === 409) stale++;
      if (loseResponse && response.status() === 201) {
        expect(await read(`${receiptPath}/corrections`)).toHaveLength(1);
        await route.fulfill({ status: 201, json: {} });
        committedBeforeLoss = true;
        return;
      }
    }
    await route.fulfill({ response });
  });

  await page.goto(
    `/finance/repayments?ledger=${ledger}&participant_id=${participant}&settlement_id=${receipt}`,
  );
  const dateAction = page.getByRole("button", {
    name: "Correct Settlement date",
    exact: true,
  });
  await expect(dateAction).toBeEnabled();
  await dateAction.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Correct Settlement date" });
  const reason = dialog.getByLabel("Reason", { exact: true });
  const date = dialog.getByLabel("Corrected Settlement date");
  const preview = dialog.getByRole("button", { name: "Preview Correction" });
  const confirmButton = dialog.getByRole("button", {
    name: "Confirm Correction",
  });
  const explanation = "Correct the date on the original receipt";
  await expect(reason).toBeFocused();
  await reason.fill(explanation);
  await date.fill("2026-10-19");
  await preview.click();
  await expect(confirmButton).toBeFocused();
  await expect(
    dialog.getByRole("region", { name: "Date Correction Allocation changes" }),
  ).toContainText("reopens by 30.00 CNY");
  await settle("5.00");
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByText(/Request a fresh complete preview/),
  ).toBeVisible();
  await expect(reason).toHaveValue(explanation);
  await expect(date).toHaveValue("2026-10-19");
  await expect(confirmButton).toHaveCount(0);
  await preview.click();
  await expect(confirmButton).toBeFocused();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);

  loseResponse = true;
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByText(/The original command is retained/),
  ).toBeVisible();
  await expect.poll(() => committedBeforeLoss).toBe(true);
  await page.reload();
  await page
    .getByRole("status", {
      name: /Correction created.*Effective date 2026-10-19/,
    })
    .getByRole("link", { name: "Open Settlement date Correction history" })
    .click();
  const history = page.getByRole("region", {
    name: "Cash repayment Correction history",
  });
  await expect(history).toContainText("Effective date 2026-10-22 → 2026-10-19");
  expect(stale).toBe(1);
  expect(committedBeforeLoss).toBe(true);
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(2);
  expect((await read(receiptPath)).creditOrigin.available).toEqual(
    money("30.00"),
  );
  expect(
    (await read(`${base}/advances/${second}`)).obligation.remaining,
  ).toEqual(money("55.00"));

  await page.goto(
    `/finance/advances?ledger=${ledger}&participant_id=${participant}&advance_id=${first}`,
  );
  await page
    .getByRole("button", { name: "Correct Advance date", exact: true })
    .click();
  const advanceDialog = page.getByRole("dialog", {
    name: "Correct Advance date",
  });
  await advanceDialog
    .getByLabel("Reason", { exact: true })
    .fill("Correct the purchase date");
  await advanceDialog.getByLabel("Corrected Advance date").fill("2026-10-21");
  await advanceDialog
    .getByRole("button", { name: "Preview Correction" })
    .click();
  const confirmAdvance = advanceDialog.getByRole("button", {
    name: "Confirm Correction",
  });
  await expect(confirmAdvance).toBeFocused();
  await expect(
    advanceDialog.getByText(/Released 40\.00 CNY as credit from this receipt/),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(advanceDialog).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Confirmed Advance source" }),
  ).toContainText("Originally recorded date");
  expect((await read(receiptPath)).creditOrigin.available).toEqual(
    money("70.00"),
  );
  const debt = (await read(`${base}/advances/${first}`)).obligations[0];
  expect(debt.remaining).toEqual(money("40.00"));
  expect(
    (await read(`${base}/accounts`)).find((a: { id: string }) => a.id === cash)
      .currentBalance,
  ).toEqual(money("75.00"));
  expect(errors).toEqual([]);
});

test("refreshes changed Advance facts before preview and shows an archived Funding Account error", async ({
  page,
  context,
  request,
}) => {
  const { advance, confirm, read, base, cash, ledger, participant } =
    await finance(request);
  const id = await advance("50.00", "2026-10-20");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.pathname.endsWith("/advance-corrections") &&
      route.request().method() === "POST"
    ) {
      expect(route.request().headers()["finance-command-version"]).toBe("3");
      expect(Object.keys(route.request().postDataJSON()).sort()).toEqual([
        "advanceId",
        "correctedTransactionDate",
        "previewToken",
        "reason",
      ]);
    }
    await route.fulfill({
      response: await route.fetch({
        url: `${backend}${url.pathname}${url.search}`,
      }),
    });
  });
  const path = `/finance/advances?ledger=${ledger}&participant_id=${participant}&advance_id=${id}`;
  await page.goto(path);
  const trigger = page.getByRole("button", {
    name: "Correct Advance date",
    exact: true,
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Correct Advance date" });
  const reason = dialog.getByLabel("Reason", { exact: true });
  const date = dialog.getByLabel("Corrected Advance date");
  const preview = dialog.getByRole("button", { name: "Preview Correction" });
  const save = dialog.getByRole("button", { name: "Confirm Correction" });
  await reason.fill("Correct the original purchase date");
  await date.fill("2026-10-21");
  await confirm(`${base}/advance-corrections`, {
    advanceId: id,
    fundingAccountId: cash,
    transactionDate: "2026-10-20",
    amount: money("50.00"),
    ownerShare: money("10.00"),
    participantShares: [{ participantId: participant, amount: money("40.00") }],
    note: "Current note from the other session",
    reason: "Correct the original spending composition",
  });
  await preview.click();
  await expect(dialog.getByRole("alert")).toContainText("The Advance changed");
  await expect(save).toHaveCount(0);
  await expect(reason).toHaveValue("Correct the original purchase date");
  await expect(date).toHaveValue("2026-10-21");
  await preview.click();
  await expect(save).toBeFocused();
  await save.click();
  await expect(dialog).toBeHidden();
  const effective = await read(`${base}/advances/${id}`);
  expect(effective).toMatchObject({
    fundingAccountId: cash,
    amount: money("50.00"),
    ownerShare: money("10.00"),
    obligations: [{ principal: money("40.00") }],
    note: "Current note from the other session",
    transactionDate: "2026-10-21",
  });

  const archived = await request.post(
    `${backend}${base}/accounts/${cash}/archive`,
  );
  expect(archived.status(), await archived.text()).toBe(200);
  await page.reload();
  await trigger.click();
  await reason.fill("Correct the date again");
  await date.fill("2026-10-23");
  await preview.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "The original Funding Account is archived",
  );
  await expect(reason).toHaveValue("Correct the date again");
  await expect(date).toHaveValue("2026-10-23");
  await expect(save).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("refreshes changed Settlement attribution, detects a date already applied, and recovers original creation", async ({
  page,
  context,
  request,
}) => {
  const {
    advance,
    prepare,
    submit,
    confirm,
    read,
    base,
    ledger,
    owner,
    participant,
    addParticipant,
    repayment,
  } = await finance(request);
  await advance("50.00", "2026-10-20");
  const path = `${base}/settlements`;
  const body = await prepare(path, repayment("30.00"));
  const receipt = await submit(path, body);
  const id = receipt.outcome.resource.id as string;
  const ledgerPath = `/finance/repayments?ledger=${ledger}&participant_id=${participant}&settlement_id=${id}`;
  const record = {
    apiBaseUrl: "http://127.0.0.1:4173/api",
    ownerId: owner,
    localSchemaVersion: 1,
    submissionId: receipt.submissionId,
    commandVersion: "1",
    operation: "createFinanceSettlement",
    workflow: "settlement",
    targetLedgerId: ledger,
    body,
    endpoint: path.slice("/api".length),
    preparedAt: receipt.admittedAt,
    state: "resolved",
    integrityBlocked: false,
    resolution: { kind: "receipt", receipt },
  };
  const errors: string[] = [];
  let staleDateResponses = 0;
  let browserCorrectionPosts = 0;
  let sourceReads = 0;
  let accountReads = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (
      staleDateResponses &&
      message.location().url.endsWith("/settlement-corrections/preview") &&
      message.text().includes("422")
    )
      return;
    errors.push(message.text());
  });
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === `${path}/${id}`) sourceReads++;
    if (url.pathname === `${base}/accounts`) accountReads++;
    if (
      url.pathname.endsWith("/settlement-corrections") &&
      route.request().method() === "POST"
    )
      browserCorrectionPosts++;
    const response = await route.fetch({
      url: `${backend}${url.pathname}${url.search}`,
    });
    if (
      url.pathname.endsWith("/settlement-corrections/preview") &&
      response.status() === 422
    )
      staleDateResponses++;
    await route.fulfill({ response });
  });
  await seed(page, [record]);
  await page.goto(ledgerPath);
  await page
    .getByRole("button", { name: "Correct Settlement date", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Correct Settlement date" });
  const reason = dialog.getByLabel("Reason", { exact: true });
  const date = dialog.getByLabel("Corrected Settlement date");
  const preview = dialog.getByRole("button", { name: "Preview Correction" });
  const save = dialog.getByRole("button", { name: "Confirm Correction" });
  await reason.fill("Correct statement date");
  await date.fill("2026-10-23");
  const correctedParticipantId = await addParticipant("Blair");
  await confirm(
    `${base}/settlement-corrections`,
    {
      settlementId: id,
      amount: money("30.00"),
      correctedParticipantId,
      reason: "Blair made the original payment",
      excessDisposition: "retainCredit",
      categoryId: null,
    },
    "3",
  );
  const sourceBefore = sourceReads;
  const accountsBefore = accountReads;
  await preview.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "The Settlement changed",
  );
  expect(sourceReads).toBeGreaterThan(sourceBefore);
  expect(accountReads).toBeGreaterThan(accountsBefore);
  await expect(reason).toHaveValue("Correct statement date");
  await expect(date).toHaveValue("2026-10-23");
  await expect(save).toHaveCount(0);
  await preview.click();
  await expect(save).toBeFocused();
  await confirm(
    `${base}/settlement-corrections`,
    {
      settlementId: id,
      correctedTransactionDate: "2026-10-23",
      reason: "Other session verified the statement date",
    },
    "5",
  );
  const sourceBefore422 = sourceReads;
  const accountsBefore422 = accountReads;
  await preview.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Another session already applied this Settlement date",
  );
  expect(staleDateResponses).toBe(1);
  expect(sourceReads).toBeGreaterThan(sourceBefore422);
  expect(accountReads).toBeGreaterThan(accountsBefore422);
  await expect(reason).toHaveValue("Correct statement date");
  await expect(date).toHaveValue("2026-10-23");
  await expect(preview).toBeDisabled();
  await expect(save).toHaveCount(0);
  expect(browserCorrectionPosts).toBe(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page
    .getByRole("button", { name: "Refresh Settlement source", exact: true })
    .click();
  await expect(
    page.getByText(
      "Settlement is confirmed. Its retained Allocations are available; current financial views refresh separately.",
    ),
  ).toBeVisible();
  expect(await stored(page)).toEqual([record]);
  const current = await read(`${path}/${id}`);
  expect(current.originalTransactionDate).toBe("2026-10-22");
  expect(current.transactionDate).toBe("2026-10-23");
  expect(errors).toEqual([]);
});
