import { describe, expect, it } from "vitest";

import {
  forgetCheckoutSession,
  rememberCheckoutSession,
  restoreCheckoutSession,
} from "./session-storage";

const session = {
  expiryAt: "2099-01-01T00:00:00Z",
  projectKey: "project",
  region: "us-central1.gcp",
  sessionId: "original-session",
};
const makeStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
};

const unavailable = () => {
  throw new Error("Storage disabled");
};

describe("Checkout session recovery", () => {
  it("retains the original Session across page loads until verified completion", () => {
    const storage = makeStorage();
    expect(
      rememberCheckoutSession(storage, session, "buyer/store", "en-US")
    ).toBeTruthy();
    expect(restoreCheckoutSession(storage, "buyer/store", "en-US")).toEqual(
      session
    );
    forgetCheckoutSession(storage);
    expect(
      restoreCheckoutSession(storage, "buyer/store", "en-US")
    ).toBeUndefined();
  });

  it("does not recover another buyer, cart, store or locale", () => {
    const storage = makeStorage();
    rememberCheckoutSession(storage, session, "buyer/store", "en-US");
    expect(
      restoreCheckoutSession(storage, "other/store", "en-US")
    ).toBeUndefined();
    expect(
      restoreCheckoutSession(storage, "buyer/other", "en-US")
    ).toBeUndefined();
    expect(
      restoreCheckoutSession(storage, "buyer/store", "en-GB")
    ).toBeUndefined();
    expect(restoreCheckoutSession(storage, null, "en-US")).toBeUndefined();
  });

  it.each(["2000-01-01T00:00:00Z", "invalid date"])(
    "rejects an unusable expiry %s",
    (expiryAt) => {
      const storage = makeStorage();
      rememberCheckoutSession(
        storage,
        { ...session, expiryAt },
        "buyer/store",
        "en-US"
      );
      expect(
        restoreCheckoutSession(storage, "buyer/store", "en-US")
      ).toBeUndefined();
    }
  );

  it("handles missing, corrupt and unavailable browser storage without initiating payment", () => {
    const storage = makeStorage();
    expect(
      restoreCheckoutSession(storage, "buyer/store", "en-US")
    ).toBeUndefined();
    storage.setItem("commerce.commercetools.checkout", "not-json");
    expect(
      restoreCheckoutSession(storage, "buyer/store", "en-US")
    ).toBeUndefined();
  });

  it("does not initiate payment when storage is blocked or the buyer is unresolved", () => {
    const storage = makeStorage();
    const blocked = {
      getItem: unavailable,
      removeItem: unavailable,
      setItem: unavailable,
    };
    expect(
      rememberCheckoutSession(blocked, session, "buyer/store", "en-US")
    ).toBeFalsy();
    expect(
      restoreCheckoutSession(blocked, "buyer/store", "en-US")
    ).toBeUndefined();
    expect(
      rememberCheckoutSession(undefined, session, "buyer/store", "en-US")
    ).toBeFalsy();
    expect(
      rememberCheckoutSession(storage, session, null, "en-US")
    ).toBeFalsy();
    expect(() => {
      forgetCheckoutSession(blocked);
    }).not.toThrow();
  });
});
