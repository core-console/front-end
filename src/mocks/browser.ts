import { setupWorker } from "msw/browser";
import { HttpNetworkFrame } from "msw/experimental";
import { isCommonAssetRequest } from "msw/utils/is-common-asset-request";

import { env } from "@/config/env";
import { handlers } from "@/mocks/handlers";
import { seedMockData } from "@/mocks/seed";

const worker = setupWorker(...handlers);

const isApiRequest = (request: Request) => {
  const requestUrl = new URL(request.url);
  const apiUrl = new URL(env.VITE_API_BASE_URL, window.location.origin);
  const apiPath = apiUrl.pathname.replace(/\/$/, "");

  return (
    requestUrl.origin === apiUrl.origin &&
    (requestUrl.pathname === apiPath ||
      requestUrl.pathname.startsWith(`${apiPath}/`))
  );
};

export const startBrowserMocking = async () => {
  seedMockData();

  await worker.start({
    onUnhandledFrame({ frame, defaults }) {
      if (!(frame instanceof HttpNetworkFrame)) {
        return;
      }

      const { request } = frame.data;

      if (isCommonAssetRequest(request)) {
        return;
      }

      if (isApiRequest(request)) {
        defaults.warn();
      }

      // Non-API traffic, including future OIDC requests, bypasses the worker.
    },
  });
};
