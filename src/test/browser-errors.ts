export type CollectedConsoleError = {
  location: string;
  message: string;
};

export type FailedResourceLoad = {
  status: number;
  statusText: string;
  urls: readonly string[];
};

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function failedResourceLoadPattern({ status, statusText }: FailedResourceLoad) {
  return new RegExp(
    `^Failed to load resource: the server responded with a status of ${status} \\(${escapeRegExp(statusText)}\\)$`,
  );
}

/**
 * Split collected console errors into the deliberate failed resource loads and
 * everything else. A match needs the exact browser message and one of the
 * expected request URLs, so an unrelated console error can never be allowed.
 */
export function partitionFailedResourceLoads(
  errors: readonly CollectedConsoleError[],
  expectation: FailedResourceLoad,
) {
  const pattern = failedResourceLoadPattern(expectation);
  const matched: CollectedConsoleError[] = [];
  const unexpected: CollectedConsoleError[] = [];
  for (const error of errors) {
    if (
      pattern.test(error.message) &&
      expectation.urls.includes(error.location)
    ) {
      matched.push(error);
    } else {
      unexpected.push(error);
    }
  }
  return { matched, unexpected };
}
