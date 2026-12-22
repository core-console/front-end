import { ProblemDetails } from "@/api/generated/schemas";

export function problemFromValue(value: unknown) {
  const parsed = ProblemDetails.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function problemFromError(error: unknown) {
  return problemFromValue(
    typeof error === "object" && error !== null && "info" in error
      ? error.info
      : undefined,
  );
}

export function problemCode(error: unknown) {
  return problemFromError(error)?.code;
}
