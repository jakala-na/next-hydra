/*{% echo imports %}*/
import type { CustomerAccountSection } from "@repo/commerce-core/customer-account/navigation";
export const accountNavigationSections: readonly CustomerAccountSection[] = [
  /*{% if enabled.sections %}*/
  {/*{{ slots.sections }}*/},
  /*{% endif %}*/
];
