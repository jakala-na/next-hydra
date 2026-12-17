import type { Locale } from "@repo/i18n/types";
import { Option, Schema } from "effect";

import { CheckoutSession } from "./schema";

const STORAGE_KEY = "commerce.commercetools.checkout";
const StoredSession = Schema.fromJsonString(
  Schema.Struct({
    buyerKey: Schema.NonEmptyString,
    locale: Schema.NonEmptyString,
    session: CheckoutSession,
  })
);
type SessionStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const restoreCheckoutSession = (
  storage: SessionStorage | undefined,
  buyerKey: string | null,
  locale: Locale,
  now = Date.now()
): CheckoutSession | undefined => {
  if (storage === undefined) {
    return undefined;
  }
  try {
    const value = storage.getItem(STORAGE_KEY);
    if (value === null || buyerKey === null) {
      return undefined;
    }
    const decoded = Schema.decodeOption(StoredSession)(value);
    if (Option.isNone(decoded)) {
      return undefined;
    }
    const stored = decoded.value;
    const expiry = Date.parse(stored.session.expiryAt);
    if (
      stored.buyerKey !== buyerKey ||
      stored.locale !== locale ||
      !Number.isFinite(expiry) ||
      expiry <= now
    ) {
      return undefined;
    }
    return stored.session;
  } catch {
    return undefined;
  }
};

/** Do not initialize payment unless its session can survive a PSP redirect. */
export const rememberCheckoutSession = (
  storage: SessionStorage | undefined,
  session: CheckoutSession,
  buyerKey: string | null,
  locale: Locale
): boolean => {
  if (buyerKey === null || storage === undefined) {
    return false;
  }
  try {
    storage.setItem(
      STORAGE_KEY,
      Schema.encodeSync(StoredSession)({ buyerKey, locale, session })
    );
    return true;
  } catch {
    return false;
  }
};

export const forgetCheckoutSession = (
  storage: SessionStorage | undefined
): void => {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // The authoritative completion already succeeded. A stale session cannot
    // authorize a different buyer and expires at its provider deadline.
  }
};
