import { checkoutMessages } from "../commerce-checkout/registry/messages";
import { hostedCheckoutMessages } from "../commerce-commercetools/registry/messages";
import { commerceMessages } from "../commerce-core/registry/messages";
import { registrationMessages } from "../company-registration/registry/messages";
import { mergeJsonObjects } from "../create-next-hydra/src/json-template";
import { searchMessages } from "../search/registry/messages";
import { catalogLocale, messagesByLocale } from "./messages-by-locale";

type MessageCatalog = (typeof messagesByLocale)["en-US"] &
  (typeof commerceMessages)["en-US"] &
  (typeof hostedCheckoutMessages)["en-US"] &
  (typeof checkoutMessages)["en-US"] &
  (typeof registrationMessages)["en-US"] &
  (typeof searchMessages)["en-US"];

// Source packages can run in isolation before a workspace is scaffolded.
export function getMessageCatalog(requestedLocale?: string): MessageCatalog {
  const locale = catalogLocale(requestedLocale);
  const messages = structuredClone(messagesByLocale[locale]);
  mergeJsonObjects(messages, commerceMessages[locale], "@repo/commerce-core");
  mergeJsonObjects(
    messages,
    {
      web: {
        checkout: {
          ...hostedCheckoutMessages[locale].web.checkout,
          ...checkoutMessages[locale].web.checkout,
        },
      },
    },
    "@repo/commerce-checkout"
  );
  mergeJsonObjects(
    messages,
    registrationMessages[locale],
    "@repo/company-registration"
  );
  mergeJsonObjects(messages, searchMessages[locale], "@repo/search");
  return messages;
}
