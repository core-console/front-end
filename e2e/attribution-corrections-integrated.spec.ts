import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { randomUUID } from "node:crypto";

const backend = process.env.FINANCE_ATTRIBUTION_TEST_BACKEND;
test.skip(!backend, "Requires the real Backend on guarded PostgreSQL.");
const money = (amount: string) => ({ amount, currency: "CNY" });

async function seedFinance(request: APIRequestContext, blairName = "Blair") {
  async function read(path: string) {
    const response = await request.get(`${backend}${path}`);
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  }
  const owner = (await read("/api/me")).id as string;
  async function create(path: string, data: object, version = "1") {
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
  }
  async function confirm(path: string, data: object, version: string) {
    const preview = await request.post(`${backend}${path}/preview`, { data });
    expect(preview.status(), await preview.text()).toBe(200);
    return create(
      path,
      { ...data, previewToken: (await preview.json()).previewToken },
      version,
    );
  }
  const ledger = await create("/api/finance/ledgers", {
    name: `Attribution ${randomUUID()}`,
  });
  const base = `/api/finance/ledgers/${ledger}`;
  const cash = await create(`${base}/accounts`, {
    name: "Receiving",
    nature: "asset",
    currency: "CNY",
    openingBalance: money("1000.00"),
    trackingStartDate: "2026-01-01",
  });
  async function participant(name: string) {
    const response = await request.post(`${backend}${base}/participants`, {
      data: { name },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()).id as string;
  }
  const alex = await participant("Alex");
  const blair = await participant(blairName);
  const advance = (participantId: string, amount: string) =>
    confirm(
      `${base}/advances`,
      {
        participantId,
        fundingAccountId: cash,
        transactionDate: "2026-10-20",
        amount: money(amount),
        ownerShare: money("0.00"),
        participantShare: money(amount),
      },
      "1",
    );
  const repay = (amount: string, retain = false) =>
    confirm(
      `${base}/settlements`,
      {
        participantId: alex,
        receivingAccountId: cash,
        transactionDate: "2026-10-22",
        amount: money(amount),
        ...(retain && { excessDisposition: "retainCredit" }),
      },
      retain ? "2" : "1",
    );
  const creditReturn = () =>
    confirm(
      `${base}/settlements`,
      {
        kind: "creditReturn",
        participantId: alex,
        payingAccountId: cash,
        transactionDate: "2026-10-26",
        amount: money("15.00"),
      },
      "8",
    );
  const position = async (participantId: string) =>
    (await read(`${base}/participants/${participantId}/positions`))[0];
  return {
    read,
    create,
    confirm,
    advance,
    repay,
    creditReturn,
    position,
    ledger,
    base,
    cash,
    participant,
    alex,
    blair,
  };
}

async function routeBackend(
  page: Page,
  options: {
    conflictPath?: string;
    loseCorrectionResponse?: () => boolean | Promise<boolean>;
  } = {},
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (
      options.conflictPath &&
      message.location().url.endsWith(options.conflictPath) &&
      message.text().includes("409")
    )
      return;
    errors.push(message.text());
  });
  await page.context().route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({
      url: `${backend}${url.pathname}${url.search}`,
    });
    if (
      route.request().method() === "POST" &&
      url.pathname.endsWith("/settlement-corrections") &&
      response.status() === 201 &&
      (await options.loseCorrectionResponse?.())
    ) {
      await route.fulfill({ status: 201, json: {} });
      return;
    }
    await route.fulfill({ response });
  });
  return errors;
}

async function confirmPreview(page: Page) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Preview Correction" }).click();
  const confirm = dialog.getByRole("button", { name: "Confirm Correction" });
  await expect(confirm).toBeFocused();
  const accessibility = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  return confirm;
}

for (const { title, moved, retainedCash, credit, withReturn } of [
  {
    title: "full debtor attribution preserves the actual payer",
    moved: "100.00",
    retainedCash: "0.00",
    credit: "60.00",
    withReturn: false,
  },
  {
    title:
      "full debtor attribution preserves the actual payer and Credit return",
    moved: "100.00",
    retainedCash: "0.00",
    credit: "75.00",
    withReturn: true,
  },
  {
    title:
      "partial debtor attribution retains eligible cash and releases the shortfall",
    moved: "60.00",
    retainedCash: "40.00",
    credit: "20.00",
    withReturn: false,
  },
]) {
  test(title, async ({ page, request }) => {
    const seeded = await seedFinance(request);
    const { base, ledger, alex, blair, cash } = seeded;
    const origin = withReturn ? await seeded.repay("30.00", true) : null;
    const advance = await seeded.advance(alex, "100.00");
    const receipt = await seeded.repay("60.00");
    const originalReceipt = await seeded.read(`${base}/settlements/${receipt}`);
    let returned: { id: string; initial: unknown } | null = null;
    if (withReturn) {
      const { obligation } = await seeded.read(`${base}/advances/${advance}`);
      await seeded.confirm(
        `${base}/settlements`,
        {
          kind: "creditApplication",
          participantId: alex,
          selectedObligationIds: [obligation.id],
          transactionDate: "2026-10-24",
          amount: money("10.00"),
        },
        "7",
      );
      const id = await seeded.creditReturn();
      returned = {
        id,
        initial: await seeded.read(`${base}/settlements/${id}`),
      };
      await seeded.confirm(
        `${base}/settlements`,
        {
          kind: "forgiveness",
          participantId: alex,
          selectedObligationIds: [obligation.id],
          transactionDate: "2026-10-26",
          amount: money("20.00"),
          reason: "Confirmed concession",
        },
        "5",
      );
    }
    const readFundingAccount = async () =>
      (await seeded.read(`${base}/accounts`)).find(
        (account: { id: string }) => account.id === cash,
      );
    const bankBefore = await readFundingAccount();
    expect(bankBefore).toMatchObject({ id: cash });
    const errors = await routeBackend(page);
    await page.goto(
      `/finance/advances?ledger=${ledger}&participant_id=${alex}&advance_id=${advance}`,
    );
    const trigger = page.getByRole("button", {
      name: "Correct debtor attribution",
    });
    await trigger.focus();
    await trigger.press("Enter");
    const dialog = page.getByRole("dialog", {
      name: "Correct debtor attribution",
    });
    await expect(dialog.getByLabel("Reason")).toBeFocused();
    await dialog.getByLabel("Recorded debtor").selectOption(alex);
    await dialog
      .getByLabel("Correct debtor", { exact: true })
      .selectOption(blair);
    await dialog.getByLabel("Share attributed to correct debtor").fill(moved);
    await dialog.getByLabel("Reason").fill("Blair incurred this share");
    const confirm = await confirmPreview(page);
    await expect(
      dialog.getByText(/Actual payer and receipt owner Alex/),
    ).toBeVisible();
    if (withReturn) {
      await expect(
        dialog.getByRole("region", {
          name: "Credit origin with actual returns",
        }),
      ).toContainText("15.00");
    }
    await confirm.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(
      page.getByText("Originally recorded debtor", { exact: true }),
    ).toBeVisible();
    expect(await seeded.position(alex)).toMatchObject({
      outstandingReceivables: money("0.00"),
      availableCredits: money(credit),
    });
    expect(await seeded.position(blair)).toMatchObject({
      outstandingReceivables: money(moved),
      availableCredits: money("0.00"),
    });
    expect(await seeded.read(`${base}/settlements/${receipt}`)).toMatchObject({
      participantId: alex,
      receivingAccountId: originalReceipt.receivingAccountId,
      transactionDate: originalReceipt.transactionDate,
      amount: money("60.00"),
      allocations: [
        { cashPaid: money(retainedCash), originalCashPaid: money("60.00") },
      ],
    });
    expect(await readFundingAccount()).toEqual(bankBefore);
    if (returned)
      expect(await seeded.read(`${base}/settlements/${returned.id}`)).toEqual(
        returned.initial,
      );
    if (origin)
      expect(
        (await seeded.read(`${base}/settlements/${origin}`)).creditOrigin
          .available,
      ).toEqual(money("15.00"));
    expect(errors).toEqual([]);
  });
}

for (const hasDebt of [false, true]) {
  test(`wrong payer receives 60 in Credit${hasDebt ? " even with eligible debt" : ""}`, async ({
    page,
    request,
  }) => {
    const seeded = await seedFinance(request);
    const { base, ledger, alex, blair } = seeded;
    const alexAdvance = await seeded.advance(alex, "100.00");
    if (hasDebt) await seeded.advance(blair, "100.00");
    const receipt = await seeded.repay("60.00");
    const errors = await routeBackend(page);
    await page.goto(
      `/finance/repayments?ledger=${ledger}&participant_id=${alex}&settlement_id=${receipt}`,
    );
    await page
      .getByRole("button", { name: "Correct Settlement attribution" })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Correct Settlement attribution",
    });
    await expect(dialog.getByLabel("Reason")).toBeFocused();
    await dialog
      .getByLabel("Actual payer and receipt owner")
      .selectOption(blair);
    await dialog.getByLabel("Reason").fill("Blair made the actual payment");
    const confirm = await confirmPreview(page);
    const positions = dialog.getByRole("region", {
      name: "Gross Participant positions",
    });
    await expect(positions).toContainText(hasDebt ? "40.00" : "-60.00");
    await confirm.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`participant_id=${blair}`));
    await expect(page.locator("#finance-title")).toBeFocused();
    await expect(
      page
        .getByText("Corrected payer and receipt owner", { exact: true })
        .first(),
    ).toBeVisible();
    expect(await seeded.position(alex)).toMatchObject({
      outstandingReceivables: money("100.00"),
    });
    expect(await seeded.position(blair)).toMatchObject({
      outstandingReceivables: money(hasDebt ? "100.00" : "0.00"),
      availableCredits: money("60.00"),
    });
    const current = await seeded.read(`${base}/settlements/${receipt}`);
    expect(current.creditOrigin).toMatchObject({
      settlementId: receipt,
      participantId: blair,
    });
    expect(current.allocations).toEqual([
      expect.objectContaining({
        cashPaid: money("0.00"),
        originalCashPaid: money("60.00"),
      }),
    ]);
    if (!hasDebt) {
      await page.goto(
        `/finance/advances?ledger=${ledger}&advance_id=${alexAdvance}`,
      );
      await expect(
        page.getByRole("button", { name: "Correct debtor attribution" }),
      ).toBeEnabled();
      await page
        .getByRole("button", { name: "Correct Advance", exact: true })
        .click();
      const ordinary = page.getByRole("dialog", { name: "Correct Advance" });
      await expect(
        ordinary.getByLabel("Participant 1", { exact: true }),
      ).toBeDisabled();
      await expect(
        ordinary.getByRole("button", { name: "Add Participant" }),
      ).toBeDisabled();
    }
    expect(errors).toEqual([]);
  });
}

test("blocks payer attribution that conflicts with an actual Credit return", async ({
  page,
  request,
}) => {
  const seeded = await seedFinance(request);
  const { base, ledger, alex, blair } = seeded;
  await seeded.advance(alex, "25.00");
  const receipt = await seeded.repay("40.00", true);
  const returned = await seeded.creditReturn();
  const originalReturn = await seeded.read(`${base}/settlements/${returned}`);
  const errors = await routeBackend(page, {
    conflictPath: "/settlement-corrections/preview",
  });
  await page.goto(
    `/finance/repayments?ledger=${ledger}&participant_id=${alex}&settlement_id=${receipt}`,
  );
  await page
    .getByRole("button", { name: "Correct Settlement attribution" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Correct Settlement attribution",
  });
  await dialog.getByLabel("Actual payer and receipt owner").selectOption(blair);
  await dialog.getByLabel("Reason").fill("Correct original payer");
  await dialog.getByRole("button", { name: "Preview Correction" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "conflicts with an actual Credit return",
  );
  await expect(
    dialog.getByRole("button", { name: "Confirm Correction" }),
  ).toHaveCount(0);
  expect(await seeded.read(`${base}/settlements/${returned}`)).toEqual(
    originalReturn,
  );
  expect(
    await seeded.read(`${base}/settlements/${receipt}/corrections`),
  ).toEqual([]);
  expect(errors).toEqual([]);
});

test("receiving Account Correction preserves original Settlement recovery after successive account changes", async ({
  page,
  request,
}) => {
  const seeded = await seedFinance(request);
  const { base, ledger, alex, cash } = seeded;
  await seeded.advance(alex, "100.00");
  const errors = await routeBackend(page);
  await page.goto(`/finance/repayments?ledger=${ledger}`);
  await page
    .getByRole("button", { name: "Record repayment", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Record repayment" });
  await dialog.getByLabel("Participant", { exact: true }).selectOption(alex);
  await dialog
    .getByLabel("Receiving Account", { exact: true })
    .selectOption(cash);
  await dialog.getByLabel("Amount", { exact: true }).fill("40.00");
  await dialog.getByLabel("Date", { exact: true }).fill("2026-10-22");
  await dialog.getByRole("button", { name: "Preview repayment" }).click();
  await dialog.getByRole("button", { name: "Confirm repayment" }).click();
  const recovery = page.getByRole("region", {
    name: "Finance submission recovery",
  });
  const sourceLink = recovery.getByRole("link", {
    name: "Open Settlement",
    exact: true,
  });
  await expect(sourceLink).toBeVisible();
  const [receipt] = await seeded.read(
    `${base}/participants/${alex}/settlements`,
  );
  const refreshed =
    "Settlement is confirmed. Its retained Allocations are available";
  await expect(recovery).toContainText(refreshed);
  for (const name of ["Wallet B", "Wallet C"]) {
    const target = await seeded.create(`${base}/accounts`, {
      name,
      nature: "asset",
      currency: "CNY",
      openingBalance: money("200.00"),
      trackingStartDate: "2026-10-22",
    });
    await seeded.confirm(
      `${base}/settlement-corrections`,
      {
        settlementId: receipt.id,
        correctedReceivingAccountId: target,
        reason: `Receipt account was ${name}`,
      },
      "4",
    );
    const sourceRead = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().endsWith(`/settlements/${receipt.id}`),
    );
    await recovery
      .getByRole("button", { name: "Refresh Settlement source" })
      .click();
    expect(await (await sourceRead).json()).toMatchObject({
      receivingAccountId: target,
    });
    await expect(
      recovery.getByRole("button", { name: "Refresh Settlement source" }),
    ).toBeEnabled();
    await expect(recovery).toContainText(refreshed);
  }
  await sourceLink.click();
  await expect(
    page.getByRole("region", { name: "Confirmed Settlement" }),
  ).toContainText("Wallet C");
  expect(
    await seeded.read(`${base}/participants/${alex}/settlements`),
  ).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("receiving Account Correction refreshes a stale source and preserves the selected replacement", async ({
  page,
  request,
}) => {
  const seeded = await seedFinance(request);
  const { base, ledger, alex } = seeded;
  const [targetB, targetC] = await Promise.all(
    ["Wallet B", "Wallet C"].map((name) =>
      seeded.create(`${base}/accounts`, {
        name,
        nature: "asset",
        currency: "CNY",
        openingBalance: money("200.00"),
        trackingStartDate: "2026-10-22",
      }),
    ),
  );
  await seeded.advance(alex, "100.00");
  const receipt = await seeded.repay("40.00");
  const errors = await routeBackend(page);
  let previews = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith("/settlement-corrections/preview")
    )
      previews++;
  });
  await page.goto(
    `/finance/repayments?ledger=${ledger}&participant_id=${alex}&settlement_id=${receipt}`,
  );
  await page.getByRole("button", { name: "Correct receiving Account" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Correct receiving Account",
  });
  const account = dialog.getByLabel("Correct receiving Account");
  const reason = dialog.getByLabel("Reason");
  const preview = dialog.getByRole("button", { name: "Preview Correction" });
  const confirm = dialog.getByRole("button", { name: "Confirm Correction" });
  await account.selectOption(targetC!);
  await reason.fill("Actual receipt arrived in Wallet C");
  await seeded.confirm(
    `${base}/settlement-corrections`,
    {
      settlementId: receipt,
      correctedReceivingAccountId: targetB,
      reason: "Change A to B",
    },
    "4",
  );
  const renamed = await request.patch(`${backend}${base}/accounts/${targetC}`, {
    data: { name: "Wallet C updated" },
  });
  expect(renamed.status(), await renamed.text()).toBe(200);
  await preview.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "receiving Account changed",
  );
  await expect(dialog).toContainText("Recorded receiving Account Wallet B");
  await expect(account.locator("option:checked")).toContainText(
    "Wallet C updated",
  );
  await expect(account).toHaveValue(targetC!);
  await expect(reason).toHaveValue("Actual receipt arrived in Wallet C");
  await expect(confirm).toHaveCount(0);
  expect(previews).toBe(1);
  await preview.click();
  await expect(confirm).toBeEnabled();
  await expect(dialog.getByRole("definition")).toHaveText([
    `Wallet B · ${targetB}`,
    `Wallet C updated · ${targetC}`,
  ]);
  const historyPath = `${base}/settlements/${receipt}/corrections`;
  expect(await seeded.read(historyPath)).toHaveLength(1);
  await confirm.click();
  await expect(dialog).toBeHidden();
  const history = await seeded.read(historyPath);
  expect(history).toHaveLength(2);
  expect(history[1].receivingAccountChange).toMatchObject({
    before: { id: targetB },
    after: { id: targetC },
  });
  expect(previews).toBe(2);
  expect(errors).toEqual([]);
});

test("receiving Account Correction refreshes a stale preview and recovers a committed receipt restatement", async ({
  page,
  request,
}) => {
  const seeded = await seedFinance(request);
  const { base, ledger, alex, cash } = seeded;
  const target = await seeded.create(`${base}/accounts`, {
    name: "Actual wallet",
    nature: "asset",
    currency: "CNY",
    openingBalance: money("200.00"),
    trackingStartDate: "2026-10-22",
  });
  await seeded.advance(alex, "90.00");
  const receipt = await seeded.repay("120.00", true);
  const returned = await seeded.creditReturn();
  const returning = await seeded.read(`${base}/settlements/${returned}`);
  const historyPath = `${base}/settlements/${receipt}/corrections`;
  let loseResponse = false;
  const errors = await routeBackend(page, {
    conflictPath: "/settlement-corrections",
    loseCorrectionResponse: async () => {
      if (!loseResponse) return false;
      const history = await seeded.read(historyPath);
      expect(history).toHaveLength(1);
      expect(history[0].receivingAccountChange.after.id).toBe(target);
      expect(await seeded.read(`${base}/settlements/${receipt}`)).toMatchObject(
        {
          receivingAccountId: target,
          amount: money("120.00"),
        },
      );
      expect(await seeded.read(`${base}/accounts`)).toContainEqual(
        expect.objectContaining({
          id: target,
          currentBalance: money("325.00"),
        }),
      );
      return true;
    },
  });
  await page.goto(
    `/finance/repayments?ledger=${ledger}&participant_id=${alex}&settlement_id=${receipt}`,
  );
  const trigger = page.getByRole("button", {
    name: "Correct receiving Account",
  });
  await trigger.focus();
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: "Correct receiving Account",
  });
  const account = dialog.getByLabel("Correct receiving Account");
  const reason = dialog.getByLabel("Reason");
  const preview = dialog.getByRole("button", { name: "Preview Correction" });
  const confirm = dialog.getByRole("button", { name: "Confirm Correction" });
  await expect(account).toBeFocused();
  await account.selectOption(target);
  await reason.fill("The receipt originally arrived in the actual wallet");
  await confirmPreview(page);
  const affected = dialog.getByRole("region", {
    name: "Affected Account balances",
  });
  await expect(affected).toContainText("200.00 CNY → 320.00 CNY");
  await expect(
    dialog.getByRole("region", {
      name: "Credit applications and actual returns",
    }),
  ).toContainText("15.00 CNY");
  const adjustment = await request.post(
    `${backend}${base}/balance-adjustments`,
    {
      data: {
        accountId: target,
        transactionDate: "2026-10-23",
        expectedDerivedBalance: money("200.00"),
        targetBalance: money("205.00"),
        expectedAccountNature: "asset",
      },
      headers: {
        "Idempotency-Key": randomUUID(),
        "Finance-Command-Version": "1",
        "Finance-Submission-Owner": (await seeded.read("/api/me")).id,
      },
    },
  );
  expect(adjustment.status(), await adjustment.text()).toBe(200);
  await confirm.press("Enter");
  await expect(
    dialog.getByText(/Request a fresh complete preview/),
  ).toBeVisible();
  await expect(account).toHaveValue(target);
  await expect(reason).toHaveValue(
    "The receipt originally arrived in the actual wallet",
  );
  await expect(confirm).toHaveCount(0);
  expect(await seeded.read(historyPath)).toEqual([]);
  await preview.click();
  await expect(confirm).toBeFocused();
  await expect(affected).toContainText("205.00 CNY → 325.00 CNY");
  loseResponse = true;
  await confirm.press("Enter");
  await expect(
    dialog.getByText(/The original command is retained/),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();
  await dialog
    .locator("form")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  const recovery = page.getByRole("region", {
    name: "Finance submission recovery",
  });
  await recovery
    .getByRole("button", { name: "Check outcome", exact: true })
    .click();
  const link = recovery.getByRole("link", {
    name: "Open Receiving Account Correction history",
  });
  await expect(link).toBeVisible();
  await page.reload();
  await link.click();
  const history = page.getByRole("region", {
    name: "Cash Correction revision 1",
  });
  await expect(history.getByRole("definition")).toHaveText([
    `Receiving · ${cash}`,
    `Actual wallet · ${target}`,
  ]);
  await expect(history).toContainText(
    "The receipt originally arrived in the actual wallet",
  );
  await expect(history).toContainText("205.00 CNY → 325.00 CNY");
  expect(await seeded.read(historyPath)).toHaveLength(1);
  expect(await seeded.read(`${base}/settlements/${returned}`)).toEqual(
    returning,
  );
  expect(errors).toEqual([]);
});

test("recovers the first payer Correction after a second correction and distinguishes same-name Participants", async ({
  page,
  request,
}) => {
  const seeded = await seedFinance(request, "Alex");
  const { base, ledger, alex, blair } = seeded;
  const casey = await seeded.participant("Casey");
  await seeded.advance(alex, "100.00");
  const receipt = await seeded.repay("60.00");
  const laterReceipt = await seeded.repay("20.00");
  let lose = false;
  const errors = await routeBackend(page, {
    conflictPath: "/settlement-corrections",
    loseCorrectionResponse: () => lose,
  });
  await page.goto(
    `/finance/repayments?ledger=${ledger}&participant_id=${alex}&settlement_id=${receipt}`,
  );
  await page
    .getByRole("button", { name: "Correct Settlement attribution" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Correct Settlement attribution",
  });
  const reason = dialog.getByLabel("Reason");
  const payer = dialog.getByLabel("Actual payer and receipt owner");
  const preview = dialog.getByRole("button", { name: "Preview Correction" });
  const confirm = dialog.getByRole("button", { name: "Confirm Correction" });
  await expect(dialog.getByText(`Recorded payer Alex · ${alex}`)).toBeVisible();
  await expect(
    payer.getByRole("option", { name: `Alex · ${blair}` }),
  ).toHaveCount(1);
  await payer.selectOption(blair);
  await reason.fill("Correct original payer");
  await preview.click();
  await expect(confirm).toBeFocused();
  await seeded.advance(blair, "100.00");
  await confirm.press("Enter");
  await expect(
    dialog.getByText(/Request a fresh complete preview/),
  ).toBeVisible();
  await expect(reason).toHaveValue("Correct original payer");
  await expect(payer).toHaveValue(blair);
  await expect(confirm).toHaveCount(0);
  const historyPath = `${base}/settlements/${receipt}/corrections`;
  expect(await seeded.read(historyPath)).toEqual([]);
  await preview.click();
  await expect(confirm).toBeFocused();
  const attribution = dialog.getByRole("definition");
  await expect(attribution).toHaveText([`Alex · ${alex}`, `Alex · ${blair}`]);
  const positions = dialog.getByRole("region", {
    name: "Gross Participant positions",
  });
  await expect(positions).toContainText("40.00 CNY");
  await expect(positions).toContainText(`Alex · ${alex}`);
  await expect(positions).toContainText(`Alex · ${blair}`);
  lose = true;
  const response = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      r.url().endsWith("/settlement-corrections") &&
      r.status() === 201,
  );
  await confirm.press("Enter");
  await (await response).finished();
  await expect(
    dialog.getByText(/The original command is retained/),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();
  await expect.poll(() => seeded.read(historyPath)).toHaveLength(1);
  await seeded.confirm(
    `${base}/settlement-corrections`,
    {
      settlementId: receipt,
      amount: money("60.00"),
      correctedParticipantId: casey,
      reason: "Casey was the actual payer",
      excessDisposition: "retainCredit",
      categoryId: null,
    },
    "3",
  );
  await page.reload();
  const historyLink = page.getByRole("link", {
    name: "Open Settlement attribution Correction history",
  });
  await expect(historyLink).toHaveAttribute(
    "href",
    `/finance/repayments?ledger=${ledger}&settlement_id=${receipt}`,
  );
  await historyLink.click();
  const first = page.getByRole("region", {
    name: "Cash Correction revision 1",
  });
  await expect(first.getByRole("definition")).toHaveText([
    `Alex · ${alex}`,
    `Alex · ${blair}`,
  ]);
  await expect(
    page.getByRole("region", { name: "Cash Correction revision 2" }),
  ).toContainText(`Casey · ${casey}`);
  const currentParticipant = page.getByRole("link", {
    name: "Inspect current Participant debt and Settlement history",
  });
  await expect(currentParticipant).toHaveAttribute(
    "href",
    `/finance/repayments?ledger=${ledger}&participant_id=${casey}&settlement_id=${receipt}`,
  );
  const refreshedHistory = page.waitForResponse(
    (r) =>
      r.url().endsWith(`/participants/${casey}/settlements`) &&
      r.status() === 200,
  );
  await currentParticipant.click();
  await (await refreshedHistory).finished();
  expect(await seeded.read(historyPath)).toHaveLength(2);
  expect(await seeded.position(casey)).toMatchObject({
    outstandingReceivables: money("0.00"),
    availableCredits: money("60.00"),
  });
  await expect(
    page.getByRole("table", { name: "Participant positions by currency" }),
  ).toContainText("60.00 CNY");
  await page.goto(
    `/finance/repayments?ledger=${ledger}&settlement_id=${laterReceipt}`,
  );
  const allocations = page.getByRole("table", {
    name: "Confirmed Allocations",
  });
  await expect(allocations).toContainText("80.00 CNY");
  await expect(allocations).toContainText("Originally 20.00 CNY");
  expect(errors).toEqual([]);
});
