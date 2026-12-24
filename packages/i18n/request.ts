import { hasLocale } from "next-intl";
import type { Formats, Messages } from "next-intl";
import { getRequestConfig } from "next-intl/server";

import { messageLocale } from "./config";
import { routing } from "./routing";

export const formats = {
  dateTime: {
    short: {
      day: "numeric",
      month: "short",
      year: "numeric",
    },
  },
  list: {
    enumeration: {
      style: "long",
      type: "conjunction",
    },
  },
  number: {
    wholeMoneyWithCurrency: {
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: 0,
      minimumFractionDigits: 0,
      style: "currency",
    },
  },
} satisfies Formats;

export default getRequestConfig(async ({ requestLocale }) => {
  // Typically corresponds to the `[locale]` segment
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested)
    ? requested
    : routing.defaultLocale;

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: Every message file has the keys of the default one; i18n's tests compare them.
  const { default: messages } = (await import(
    `./messages/${messageLocale(locale)}.json`
  )) as { default: Messages };
  return { formats, locale, messages };
});
