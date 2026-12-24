import type { Locale } from "@repo/i18n";

/** Editorial dates use UTC so the calendar day is stable across server regions. */
export function formatArticleDate(
  value: string | null | undefined,
  locale: Locale
) {
  if (!value) {
    return undefined;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return undefined;
  }
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}
