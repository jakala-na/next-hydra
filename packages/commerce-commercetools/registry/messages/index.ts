import type { CatalogLocale } from "../../../i18n/messages-by-locale";
import deDE from "./de-DE.json" with { type: "json" };
import enGB from "./en-GB.json" with { type: "json" };
import enUS from "./en-US.json" with { type: "json" };
import esES from "./es-ES.json" with { type: "json" };
import frFR from "./fr-FR.json" with { type: "json" };
import itIT from "./it-IT.json" with { type: "json" };
import nlNL from "./nl-NL.json" with { type: "json" };
import ptPT from "./pt-PT.json" with { type: "json" };

export const hostedCheckoutMessages: Readonly<
  Record<CatalogLocale, typeof enUS>
> = {
  "de-DE": deDE,
  "en-GB": enGB,
  "en-US": enUS,
  "es-ES": esES,
  "fr-FR": frFR,
  "it-IT": itIT,
  "nl-NL": nlNL,
  "pt-PT": ptPT,
};
