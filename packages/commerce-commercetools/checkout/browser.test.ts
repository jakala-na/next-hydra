import { describe, expect, it, vi } from "vitest";

import { startCheckoutFlow } from "./browser";
import type { CheckoutBrowserSdk } from "./browser";
import { restoreCheckoutSession } from "./session-storage";

const session = {
  expiryAt: "2099-01-01T00:00:00Z",
  projectKey: "project",
  region: "us-central1.gcp",
  sessionId: "original-session",
};
const setup = () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
  const persisted: string[] = [];
  const ctc = vi.fn<CheckoutBrowserSdk>(() => {
    persisted.push(
      restoreCheckoutSession(storage, "buyer/store", "en-US")?.sessionId ??
        "missing"
    );
  });
  return {
    buyerKey: "buyer/store",
    ctc,
    locale: "en-US" as const,
    onComplete: vi.fn<(id: string) => void>(),
    onFailure: vi.fn<() => void>(),
    paymentReference: "payment-reference",
    persisted,
    session,
    storage,
  };
};

describe("Checkout Browser SDK adapter", () => {
  it("persists and resumes the exact Session with the PSP reference before invoking the SDK", () => {
    const test = setup();
    expect(startCheckoutFlow(test)).toBeTruthy();
    expect(test.persisted).toEqual(["original-session"]);
    expect(test.ctc).toHaveBeenCalledExactlyOnceWith(
      "checkoutFlow",
      expect.objectContaining({
        locale: "en-US",
        paymentReference: "payment-reference",
        projectKey: "project",
        region: "us-central1.gcp",
        sessionId: "original-session",
        skipPaymentSuccessPage: true,
      })
    );
  });

  it("only forwards schema-validated completion candidates for server verification", () => {
    const test = setup();
    startCheckoutFlow(test);
    const config = test.ctc.mock.calls[0]?.[1];
    config?.onInfo({
      code: "checkout_completed",
      payload: { order: { id: "candidate-order" } },
    });
    config?.onInfo({
      code: "checkout_completed",
      payload: { order: { id: "" } },
    });
    config?.onInfo({ code: "payment_completed" });
    expect(test.onComplete).toHaveBeenCalledExactlyOnceWith("candidate-order");
    expect(test.persisted).toEqual(["original-session"]);
  });

  it("retains the original Session when the SDK reports an error", () => {
    const test = setup();
    startCheckoutFlow(test);
    test.ctc.mock.calls[0]?.[1].onError();
    expect(test.onFailure).toHaveBeenCalledOnce();
    expect(
      restoreCheckoutSession(test.storage, test.buyerKey, test.locale)
    ).toEqual(session);
  });

  it.each(["2000-01-01T00:00:00Z", "invalid date"])(
    "never starts payment with an unusable expiry %s",
    (expiryAt) => {
      const test = setup();
      expect(
        startCheckoutFlow({ ...test, session: { ...session, expiryAt } })
      ).toBeFalsy();
      expect(test.ctc).not.toHaveBeenCalled();
      expect(test.onFailure).toHaveBeenCalledOnce();
    }
  );

  it("never starts payment if recovery storage or the SDK is unavailable", () => {
    const test = setup();
    expect(startCheckoutFlow({ ...test, storage: undefined })).toBeFalsy();
    expect(startCheckoutFlow({ ...test, ctc: undefined })).toBeFalsy();
    expect(test.ctc).not.toHaveBeenCalled();
  });
});
