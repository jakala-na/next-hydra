"use client";

import type { CartId } from "@repo/commerce-core/domain/cart";
import { moneyToUnits } from "@repo/commerce-core/domain/money";
import type { OrderPlacementResult } from "@repo/commerce-core/domain/order";
import { useLocale, useTranslations } from "@repo/i18n";
import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ComponentProps } from "react";

import type {
  PlaceCheckoutOrderAction,
  PlaceCheckoutOrderActionInput,
} from "./action-contract";
import { paymentMethodLabel } from "./payment-method-label";

export type CompleteCheckoutPaymentAction = (
  action: Extract<
    OrderPlacementResult,
    { readonly _tag: "PaymentActionRequired" }
  >["paymentAction"]
) => Promise<{ readonly message?: string; readonly succeeded: boolean }>;

export interface CheckoutPlaceOrderFormProps {
  readonly cartId: CartId;
  readonly completePaymentAction?: CompleteCheckoutPaymentAction;
  readonly placeOrderAction: PlaceCheckoutOrderAction;
  readonly refreshCheckout?: () => void;
}

type FormSubmitHandler = NonNullable<ComponentProps<"form">["onSubmit"]>;

interface PlaceOrderFormState {
  readonly result: Awaited<ReturnType<PlaceCheckoutOrderAction>> | null;
  readonly revision: number;
}

const INITIAL_PLACE_ORDER_FORM_STATE: PlaceOrderFormState = {
  result: null,
  revision: 0,
};

const refreshBrowserCheckout = () => {
  globalThis.location.reload();
};

const checkoutRefreshRequired = (result: PlaceOrderFormState["result"]) =>
  result?._tag === "Failure" &&
  (result.failure.error._tag === "CheckoutPaymentRejected" ||
    result.failure.error._tag === "CheckoutPaymentPreparationRefreshRequired" ||
    result.failure.error._tag === "CheckoutOrderPlacementUnavailable");

const formatMoney = (
  locale: string,
  money: Extract<
    OrderPlacementResult,
    { readonly _tag: "Placed" }
  >["order"]["totalPrice"]
) =>
  new Intl.NumberFormat(locale, {
    currency: money.currencyCode,
    style: "currency",
  }).format(moneyToUnits(money));

export function CheckoutPlaceOrderForm({
  cartId,
  completePaymentAction,
  placeOrderAction,
  refreshCheckout = refreshBrowserCheckout,
}: CheckoutPlaceOrderFormProps) {
  const t = useTranslations("web.checkout");
  const locale = useLocale();
  const handledClientToken = useRef<string | undefined>(undefined);
  const [clientFailure, setClientFailure] = useState<string>();
  const [isCompletingPayment, setIsCompletingPayment] = useState(false);
  const placeOrderReducer = useCallback(
    async (
      previousState: PlaceOrderFormState,
      input: PlaceCheckoutOrderActionInput
    ): Promise<PlaceOrderFormState> => ({
      result: await placeOrderAction(previousState.result, input),
      revision: previousState.revision + 1,
    }),
    [placeOrderAction]
  );
  const [actionState, formAction, isPending] = useActionState(
    placeOrderReducer,
    INITIAL_PLACE_ORDER_FORM_STATE
  );
  const actionResult = actionState.result;
  const placement =
    actionResult?._tag === "Success" ? actionResult.success : undefined;
  const placeOrderInput = useMemo<PlaceCheckoutOrderActionInput>(
    () => ({ cart: { id: cartId } }),
    [cartId]
  );

  useEffect(() => {
    if (checkoutRefreshRequired(actionResult)) {
      refreshCheckout();
    }
  }, [actionResult, refreshCheckout]);

  useEffect(() => {
    if (
      placement?._tag !== "PaymentActionRequired" ||
      handledClientToken.current === placement.paymentAction.clientToken
    ) {
      return;
    }
    handledClientToken.current = placement.paymentAction.clientToken;
    setIsCompletingPayment(true);
    setClientFailure(undefined);
    void (
      completePaymentAction?.(placement.paymentAction) ??
      Promise.resolve({
        message: t("order.unavailable"),
        succeeded: false,
      })
    )
      // oxlint-disable-next-line promise/always-return -- Both branches only update UI state.
      .then((completion) => {
        if (!completion.succeeded) {
          handledClientToken.current = undefined;
          setClientFailure(
            completion.message ?? t("order.authenticationFailed")
          );
          return;
        }
        startTransition(() => {
          formAction(placeOrderInput);
        });
      })
      .catch(() => {
        handledClientToken.current = undefined;
        setClientFailure(t("order.authenticationFailed"));
      })
      .finally(() => {
        setIsCompletingPayment(false);
      });
  }, [
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A retry can return the same placement object with a new revision.
    actionState.revision,
    completePaymentAction,
    formAction,
    placeOrderInput,
    placement,
    t,
  ]);

  if (placement?._tag === "Placed") {
    return (
      <section
        className="grid gap-3"
        data-order-confirmation={placement.order.id}
      >
        <h2 className="font-semibold text-xl">{t("order.confirmed")}</h2>
        <p>{t("order.number", { number: placement.order.number })}</p>
        <p data-order-payment-method>
          {paymentMethodLabel(placement.order.paymentMethod, t)}
        </p>
        <p
          data-commerce-money="order-total"
          data-currency={placement.order.totalPrice.currencyCode}
          data-minor-amount={placement.order.totalPrice.centAmount}
        >
          {formatMoney(locale, placement.order.totalPrice)}
        </p>
        {placement.paymentStatus === "pending" ? (
          <output>{t("order.pending")}</output>
        ) : null}
      </section>
    );
  }

  const failure =
    actionResult?._tag === "Failure"
      ? actionResult.failure.displayMessage
      : clientFailure;
  const busy = isPending || isCompletingPayment;
  const submit: FormSubmitHandler = (event) => {
    event.preventDefault();
    startTransition(() => {
      formAction(placeOrderInput);
    });
  };

  return (
    <form className="grid gap-4" onSubmit={submit}>
      {failure === undefined ? null : (
        <p className="text-destructive text-sm" role="alert">
          {failure}
        </p>
      )}
      {placement?._tag === "PlacementPending" ? (
        <output>{t("order.processing")}</output>
      ) : null}
      <button
        className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm disabled:opacity-50"
        disabled={busy}
        type="submit"
      >
        {t(busy ? "order.placing" : "order.place")}
      </button>
    </form>
  );
}
