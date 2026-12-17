import type { Locale } from "@repo/i18n";

import type { CMSLocale } from "../../types";

export const transformLocale = (locale: Locale) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: CMSLocale is the lowercase form of Locale.
  locale.toLowerCase() as CMSLocale;
