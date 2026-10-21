import type { Locale } from "@repo/i18n/types";
import { Schema } from "effect";

import { CheckoutCompleted } from "./schema";
import type { CheckoutSession } from "./schema";
import { rememberCheckoutSession } from "./session-storage";

interface CheckoutBrowserMessage {
  readonly code?: string;
  readonly payload?: unknown;
}
interface CheckoutBrowserConfiguration extends Omit<
  CheckoutSession,
  "expiryAt"
> {
  readonly locale: string;
  readonly paymentReference?: string;
  readonly skipPaymentSuccessPage: boolean;
  readonly onInfo: (message: CheckoutBrowserMessage) => void;
  readonly onError: () => void;
}
export type CheckoutBrowserSdk = (
  method: "checkoutFlow",
  configuration: CheckoutBrowserConfiguration
) => void;

declare global {
  interface Window {
    ctc?: CheckoutBrowserSdk;
  }
}

/** Persist before payment can redirect; a return always reuses this Session. */
export const startCheckoutFlow = ({
  session,
  locale,
  buyerKey,
  paymentReference,
  storage,
  ctc,
  onFailure,
  onComplete,
}: {
  readonly session: CheckoutSession;
  readonly locale: Locale;
  readonly buyerKey: string | null;
  readonly paymentReference: string | undefined;
  readonly storage:
    | Pick<Storage, "getItem" | "setItem" | "removeItem">
    | undefined;
  readonly ctc: CheckoutBrowserSdk | undefined;
  readonly onFailure: () => void;
  readonly onComplete: (orderId: string) => void;
}): boolean => {
  const expiry = Date.parse(session.expiryAt);
  if (
    ctc === undefined ||
    !Number.isFinite(expiry) ||
    expiry <= Date.now() ||
    !rememberCheckoutSession(storage, session, buyerKey, locale)
  ) {
    onFailure();
    return false;
  }
  ctc("checkoutFlow", {
    locale,
    onError: onFailure,
    onInfo: (message) => {
      const completion = Schema.decodeUnknownOption(CheckoutCompleted)(message);
      if (completion._tag === "Some") {
        onComplete(completion.value.payload.order.id);
      }
    },
    paymentReference,
    projectKey: session.projectKey,
    region: session.region,
    sessionId: session.sessionId,
    skipPaymentSuccessPage: true,
  });
  return true;
};
