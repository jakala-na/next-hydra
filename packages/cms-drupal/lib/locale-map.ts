// Keep the native IDs used by previously installed recipes. Additional
// regional locales use their full tag so their content stays distinct.
const nativeLangcodes: Readonly<Record<string, string>> = {
  "de-DE": "de",
  "en-US": "en",
  "es-ES": "es",
  "fr-FR": "fr",
  "it-IT": "it",
  "nl-NL": "nl",
};

export const drupalLangcode = (locale: string): string =>
  nativeLangcodes[locale] ?? locale.toLowerCase();
