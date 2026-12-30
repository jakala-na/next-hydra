import type { useTranslations } from "@repo/i18n";
import type { PaymentMethodSummary } from "@repo/payments";

const CARD_BRAND_NAMES = new Map<string, string>([
  ["amex", "American Express"],
  ["cartes_bancaires", "Cartes Bancaires"],
  ["diners", "Diners Club"],
  ["discover", "Discover"],
  ["jcb", "JCB"],
  ["mastercard", "Mastercard"],
  ["unionpay", "UnionPay"],
  ["visa", "Visa"],
]);

export const paymentMethodLabel = (
  paymentMethod: PaymentMethodSummary,
  t: ReturnType<typeof useTranslations<"web.checkout">>
) =>
  paymentMethod.method === "netTerms"
    ? t("paymentOptions.netTerms", { days: paymentMethod.termsInDays })
    : t("order.endingIn", {
        brand:
          CARD_BRAND_NAMES.get(paymentMethod.cardBrand) ??
          paymentMethod.cardBrand,
        lastFour: paymentMethod.lastFour,
      });
