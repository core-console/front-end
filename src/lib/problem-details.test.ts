import { describe, expect, it } from "vitest";

import {
  problemCode,
  problemFromError,
  problemFromValue,
} from "@/lib/problem-details";

const problem = {
  code: "validation_error",
  detail: "Bad input.",
  status: 422,
  title: "Validation failed",
  type: "about:blank",
};

describe("problem details helpers", () => {
  it("parses a valid problem from an error wrapper", () => {
    expect(problemFromError({ info: problem })).toMatchObject(problem);
    expect(problemCode({ info: problem })).toBe("validation_error");
  });

  it("returns undefined for missing or invalid problem payloads", () => {
    expect(problemFromError(undefined)).toBeUndefined();
    expect(problemFromError(null)).toBeUndefined();
    expect(problemFromError({ info: { code: "bad" } })).toBeUndefined();
    expect(problemCode(new Error("boom"))).toBeUndefined();
    expect(problemFromValue(null)).toBeUndefined();
  });

  it("parses raw values for rejection and response-body call sites", () => {
    expect(problemFromValue(problem)).toMatchObject(problem);
    expect(problemCode({ info: { ...problem, code: null } })).toBeNull();
  });
});
