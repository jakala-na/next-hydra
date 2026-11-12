import { drupalLangcode } from "../../../packages/cms-drupal/lib/locale-map.ts";
import { localization } from "../../../packages/site-config/index.ts";

const names = new Intl.DisplayNames(["en"], { type: "language" });
const locales = localization.locales.map((locale) => ({
  code: drupalLangcode(locale),
  name: names.of(locale),
  prefix: locale === localization.defaultLocale ? "" : locale,
}));

process.stdout.write(
  JSON.stringify({
    defaultLangcode: drupalLangcode(localization.defaultLocale),
    locales,
  }) + "\n"
);
