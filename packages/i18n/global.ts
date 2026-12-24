import type { getMessageCatalog } from "./catalog";
import type { formats } from "./request";
import type { routing } from "./routing";

declare module "next-intl" {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    // oxlint-disable-next-line typescript/no-generated-empty-object-type -- A CMS-only selection can have no contributed messages.
    Messages: ReturnType<typeof getMessageCatalog>;
    Formats: typeof formats;
  }
}
