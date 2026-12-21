import {
  captureRequestError,
  getCurrentScope,
  getIsolationScope,
  init,
  withIsolationScope,
  withScope,
} from "@sentry/nextjs";

import { keys } from "./keys";

const isDevelopment = process.env.NODE_ENV === "development";

const opts = {
  dsn: keys().NEXT_PUBLIC_SENTRY_DSN,
  enableLogs: isDevelopment,
  spotlight: isDevelopment,
  tracesSampleRate: isDevelopment ? 1 : 0.1,
} satisfies Parameters<typeof init>[0];

export const initializeSentry = () => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    init(opts);
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    init(opts);
  }
};

/**
 * Runs a callback in the context the server started in, outside any request.
 * Next.js puts AsyncLocalStorage on the global object and loads this file
 * before it serves a page.
 */
const runOutsideRequests =
  globalThis.AsyncLocalStorage?.snapshot?.() ??
  ((report: () => void) => {
    report();
  });

/**
 * Reports a request's error to Sentry. A page that fails while Next.js
 * prerenders it would fail again in Sentry, since Sentry timestamps the event
 * and Next.js forbids reading the clock while it prerenders. The report runs
 * outside the request, with the request's Sentry scopes.
 */
export const captureSentryRequestError: typeof captureRequestError = (
  ...args
) => {
  const scope = getCurrentScope();
  const isolationScope = getIsolationScope();
  runOutsideRequests(() => {
    withIsolationScope(isolationScope, () => {
      withScope(scope, () => {
        captureRequestError(...args);
      });
    });
  });
};
