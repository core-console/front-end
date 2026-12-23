import { describe, expect, it } from "vitest";

import {
  accountIdentityFor,
  accountIdentityLabel,
  buildAccountIdentities,
  buildAccountWorkflowLabels,
  shortAccountId,
} from "./account-identity";
import { locale } from "@/lib/i18n";

const firstShared = {
  id: "44444444-4444-4444-8444-444444444444",
  name: "Shared",
};
const secondShared = {
  id: "66666666-6666-4666-8666-666666666666",
  name: "Shared",
};
const unique = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Operating cash",
};

describe("Account identity", () => {
  it("derives a stable short Account ID from the UUID", () => {
    expect(shortAccountId(firstShared.id)).toBe("44444444");
    expect(shortAccountId(secondShared.id)).toBe("66666666");
    expect(shortAccountId("20000000-0000-4000-8000-000000000001")).toBe(
      "00000001",
    );
    expect(shortAccountId("20000000-0000-4000-8000-000000000002")).toBe(
      "00000002",
    );
    expect(shortAccountId("short")).toBe("short");
  });

  it("adds the full Account ID only for ambiguous names, independent of row order", () => {
    const forward = buildAccountIdentities(
      [firstShared, secondShared, unique],
      locale,
    );
    const reversed = buildAccountIdentities(
      [unique, secondShared, firstShared],
      locale,
    );
    expect(forward.get(firstShared.id)).toEqual({
      ambiguous: true,
      id: firstShared.id,
      label: `Shared（Account ID ${firstShared.id}）`,
      shortId: "44444444",
    });
    expect(forward.get(secondShared.id)).toEqual({
      ambiguous: true,
      id: secondShared.id,
      label: `Shared（Account ID ${secondShared.id}）`,
      shortId: "66666666",
    });
    expect(forward.get(unique.id)).toEqual({
      ambiguous: false,
      id: unique.id,
      label: "Operating cash",
      shortId: "22222222",
    });
    expect(reversed.get(firstShared.id)).toEqual(forward.get(firstShared.id));
    expect(reversed.get(secondShared.id)).toEqual(forward.get(secondShared.id));
    for (const identity of [...forward.values(), ...reversed.values()]) {
      expect(identity.label).not.toMatch(/of 2|第 \d+ 个/);
    }
  });

  it("keeps English labels for non-zh callers and exposes plain workflow labels", () => {
    expect(accountIdentityLabel(firstShared, true)).toBe(
      `Shared (Account ID ${firstShared.id})`,
    );
    expect(accountIdentityLabel(unique, false)).toBe("Operating cash");
    expect(
      buildAccountWorkflowLabels([
        {
          ...firstShared,
          currency: "CNY",
          currentBalance: { amount: "0", currency: "CNY" },
          nature: "asset",
          openingBalance: { amount: "0", currency: "CNY" },
          status: "active",
          trackingStartDate: "2026-01-01",
        },
        {
          ...secondShared,
          currency: "CNY",
          currentBalance: { amount: "0", currency: "CNY" },
          nature: "asset",
          openingBalance: { amount: "0", currency: "CNY" },
          status: "active",
          trackingStartDate: "2026-01-01",
        },
      ]),
    ).toEqual(
      new Map([
        [firstShared.id, `Shared (Account ID ${firstShared.id})`],
        [secondShared.id, `Shared (Account ID ${secondShared.id})`],
      ]),
    );
  });

  it("computes ambiguity for a newly created or edited Account against the current list", () => {
    expect(
      accountIdentityFor(
        [firstShared, secondShared],
        { id: secondShared.id, name: "Renamed" },
        locale,
      ),
    ).toMatchObject({ ambiguous: false, label: "Renamed" });
    expect(
      accountIdentityFor(
        [firstShared],
        { id: secondShared.id, name: "Shared" },
        locale,
      ),
    ).toMatchObject({
      ambiguous: true,
      label: `Shared（Account ID ${secondShared.id}）`,
    });
  });
});
