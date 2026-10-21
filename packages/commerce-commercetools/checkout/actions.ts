"use server";

import { CommerceActions } from "@repo/commerce-commercetools/checkout/bindings";
import { getTranslations } from "@repo/i18n";

// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- This constructs serialized Action procedures from the application binding, not an Effect service.
import { makeCheckoutProcedures } from "./procedures";
import type { CheckoutActionResult, CheckoutCompletionInput } from "./schema";

const procedures = makeCheckoutProcedures(CommerceActions);
const start = procedures.start.toFormAction({
  getFailureMessage: async (error, { locale }) => {
    const t = await getTranslations({
      locale,
      namespace: "web.commercetoolsCheckout",
    });
    return t(
      error._tag === "CommercetoolsCheckoutSessionOutcomeUnknown"
        ? "sessionOutcomeUnknown"
        : "startFailed"
    );
  },
});
const complete = procedures.complete.toAction();

export const startCheckoutAction = async (
  previous: CheckoutActionResult | null,
  form: FormData
): Promise<CheckoutActionResult> => await start(previous, form);
export const completeCheckoutAction = async (
  input: typeof CheckoutCompletionInput.Type
) => await complete(input);
