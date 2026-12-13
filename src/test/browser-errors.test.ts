import { describe, expect, it } from "vitest";

import { partitionFailedResourceLoads } from "./browser-errors";

const selectedDayUrl =
  "http://127.0.0.1:4173/api/finance/ledgers/ledger-id/transactions?fromDate=2026-08-16&toDate=2026-08-16";
const selectedDayFailure = {
  location: selectedDayUrl,
  message:
    "Failed to load resource: the server responded with a status of 503 (Service Unavailable)",
};
const expectation = {
  status: 503,
  statusText: "Service Unavailable",
  urls: [selectedDayUrl],
};

describe("browser error expectations", () => {
  it("accepts only the exact deliberately failed resource load", () => {
    expect(
      partitionFailedResourceLoads([selectedDayFailure], expectation),
    ).toEqual({ matched: [selectedDayFailure], unexpected: [] });
  });

  it("rejects an unrelated console error that contains the same status", () => {
    const unrelated = {
      location: selectedDayUrl,
      message:
        "Selected-day retry failed with 503 while the proxy was unavailable.",
    };

    expect(
      partitionFailedResourceLoads(
        [selectedDayFailure, unrelated],
        expectation,
      ),
    ).toEqual({ matched: [selectedDayFailure], unexpected: [unrelated] });
  });

  it("rejects the expected message from a different request URL", () => {
    const unrelatedRequest = {
      ...selectedDayFailure,
      location: "http://127.0.0.1:4173/api/finance/ledgers/other/transactions",
    };

    expect(
      partitionFailedResourceLoads([unrelatedRequest], expectation),
    ).toEqual({ matched: [], unexpected: [unrelatedRequest] });
  });

  it("rejects a failed resource load with different status text", () => {
    const unexpected = {
      ...selectedDayFailure,
      message:
        "Failed to load resource: the server responded with a status of 503 ()",
    };

    expect(partitionFailedResourceLoads([unexpected], expectation)).toEqual({
      matched: [],
      unexpected: [unexpected],
    });
  });
});
