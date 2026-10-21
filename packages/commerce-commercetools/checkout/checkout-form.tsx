"use client";

import { Button } from "@repo/design-system/components/ui/button";
import { useTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import Script from "next/script";
import { useActionState, useRef, useState } from "react";

import { completeCheckoutAction, startCheckoutAction } from "./actions";
import { startCheckoutFlow } from "./browser";
import type { CheckoutSession } from "./schema";
import {
  forgetCheckoutSession,
  restoreCheckoutSession,
} from "./session-storage";

const SDK_URL =
  "https://unpkg.com/@commercetools/checkout-browser-sdk@1.7.5/browser/sdk.js";
const checkoutStorage = () => {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
};

function CheckoutSessionView({
  session,
  locale,
  buyerKey,
  paymentReference,
  onFailure,
}: {
  readonly session: CheckoutSession;
  readonly locale: Locale;
  readonly buyerKey: string | null;
  readonly paymentReference: string | undefined;
  readonly onFailure: () => void;
}) {
  const started = useRef(false);
  const completing = useRef(false);
  const complete = async (orderId: string) => {
    if (completing.current) {
      return;
    }
    completing.current = true;
    try {
      const result = await completeCheckoutAction({ orderId });
      if (result._tag === "Failure") {
        onFailure();
        return;
      }
      forgetCheckoutSession(checkoutStorage());
      window.location.assign(
        `/${locale}/checkout/orders/${encodeURIComponent(result.success.id)}`
      );
    } catch {
      onFailure();
    }
  };
  const initialize = () => {
    if (started.current) {
      return;
    }
    started.current = startCheckoutFlow({
      buyerKey,
      ctc: window.ctc,
      locale,
      onComplete: (orderId) => {
        void complete(orderId);
      },
      onFailure,
      paymentReference,
      session,
      storage: checkoutStorage(),
    });
  };
  return (
    <>
      <Script src={SDK_URL} onReady={initialize} onError={onFailure} />
      <div data-ctc="" />
    </>
  );
}

export function CheckoutForm({
  locale,
  buyerKey,
  returning,
  paymentReference,
}: {
  readonly locale: Locale;
  readonly buyerKey: string | null;
  readonly returning: boolean;
  readonly paymentReference: string | undefined;
}) {
  const t = useTranslations("web.commercetoolsCheckout");
  const [result, action, pending] = useActionState(startCheckoutAction, null);
  const [restored, setRestored] = useState<CheckoutSession>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const session = result?._tag === "Success" ? result.success : restored;
  const recoveryFailed =
    returning &&
    ready &&
    (restored === undefined || paymentReference === undefined);
  const mustRefresh =
    failed ||
    (result?._tag === "Failure" &&
      result.failure.error._tag ===
        "CommercetoolsCheckoutSessionOutcomeUnknown");
  return (
    <section className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-8">
      <h1 className="text-2xl font-semibold">{t("title")}</h1>
      <Script
        src={SDK_URL}
        onReady={() => {
          setRestored(
            restoreCheckoutSession(checkoutStorage(), buyerKey, locale)
          );
          setReady(true);
        }}
        onError={() => {
          setFailed(true);
        }}
      />
      {result?._tag === "Failure" && (
        <p role="alert">{result.failure.displayMessage}</p>
      )}
      {failed && <p role="alert">{t("checkoutFailed")}</p>}
      {recoveryFailed && <p role="alert">{t("returnFailed")}</p>}
      {ready && session === undefined && !mustRefresh && !returning && (
        <form action={action}>
          <Button disabled={pending} type="submit">
            {pending ? t("starting") : t("start")}
          </Button>
        </form>
      )}
      {mustRefresh && !recoveryFailed && (
        <a
          href={
            returning
              ? `/${locale}/checkout?paymentReference=${encodeURIComponent(paymentReference ?? "")}`
              : `/${locale}/checkout`
          }
        >
          {t("refresh")}
        </a>
      )}
      {ready && session !== undefined && !recoveryFailed && (
        <CheckoutSessionView
          key={session.sessionId}
          session={session}
          locale={locale}
          buyerKey={buyerKey}
          paymentReference={paymentReference}
          onFailure={() => {
            setFailed(true);
          }}
        />
      )}
    </section>
  );
}
