import { routing } from "@repo/i18n/routing";
import { describe, expect, it } from "vitest";

import {
  forgetCheckoutSession,
  rememberCheckoutSession,
  restoreCheckoutSession,
} from "./session-storage";

const { defaultLocale, locales } = routing;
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
      rememberCheckoutSession(storage, session, "buyer/store", defaultLocale)
    ).toBeTruthy();
    expect(
      restoreCheckoutSession(storage, "buyer/store", defaultLocale)
    ).toEqual(session);
    forgetCheckoutSession(storage);
    expect(
      restoreCheckoutSession(storage, "buyer/store", defaultLocale)
    ).toBeUndefined();
  });

  it("does not recover another buyer, cart or store", () => {
    const storage = makeStorage();
    rememberCheckoutSession(storage, session, "buyer/store", defaultLocale);
    expect(
      restoreCheckoutSession(storage, "other/store", defaultLocale)
    ).toBeUndefined();
    expect(
      restoreCheckoutSession(storage, "buyer/other", defaultLocale)
    ).toBeUndefined();
    expect(
      restoreCheckoutSession(storage, null, defaultLocale)
    ).toBeUndefined();
  });

  it("does not recover a session for a different configured locale", ({
    skip,
  }) => {
    const otherLocale = locales.find((locale) => locale !== defaultLocale);
    if (otherLocale === undefined) {
      skip("This workspace has one locale");
      return;
    }
    const storage = makeStorage();
    rememberCheckoutSession(storage, session, "buyer/store", defaultLocale);
    expect(
      restoreCheckoutSession(storage, "buyer/store", otherLocale)
    ).toBeUndefined();
  });

  it.each(["2000-01-01T00:00:00Z", "invalid date"])(
    "rejects an unusable expiry %s",
    (expiryAt) => {
      const storage = makeStorage();
      rememberCheckoutSession(
        storage,
        { ...session, expiryAt },
        "buyer/store",
        defaultLocale
      );
      expect(
        restoreCheckoutSession(storage, "buyer/store", defaultLocale)
      ).toBeUndefined();
    }
  );

  it("handles missing, corrupt and unavailable browser storage without initiating payment", () => {
    const storage = makeStorage();
    expect(
      restoreCheckoutSession(storage, "buyer/store", defaultLocale)
    ).toBeUndefined();
    storage.setItem("commerce.commercetools.checkout", "not-json");
    expect(
      restoreCheckoutSession(storage, "buyer/store", defaultLocale)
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
      rememberCheckoutSession(blocked, session, "buyer/store", defaultLocale)
    ).toBeFalsy();
    expect(
      restoreCheckoutSession(blocked, "buyer/store", defaultLocale)
    ).toBeUndefined();
    expect(
      rememberCheckoutSession(undefined, session, "buyer/store", defaultLocale)
    ).toBeFalsy();
    expect(
      rememberCheckoutSession(storage, session, null, defaultLocale)
    ).toBeFalsy();
    expect(() => {
      forgetCheckoutSession(blocked);
    }).not.toThrow();
  });
});
