import "./global";

export type { MessageKeys, Messages, NestedKeyOf } from "next-intl";
export {
  createTranslator,
  hasLocale,
  type Locale,
  NextIntlClientProvider,
  useFormatter,
  useLocale,
  useTranslations,
} from "next-intl";
export { getLocale, getTranslations } from "next-intl/server";
