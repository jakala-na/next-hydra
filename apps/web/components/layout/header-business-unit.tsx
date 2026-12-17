import { BusinessUnitSwitcher } from "@repo/commerce-b2b/commerce-context/business-unit-switcher";
import { selectB2CPurchasing } from "@repo/commerce-b2c/commerce-context/actions";
import { getLocale } from "@repo/i18n";

import { selectBusinessUnit } from "@/lib/commerce-context-actions";

export async function HeaderBusinessUnit() {
  const locale = await getLocale();
  return (
    <BusinessUnitSwitcher
      locale={locale}
      onSwitchBusinessUnit={selectBusinessUnit}
      onSelectB2CPurchasing={selectB2CPurchasing}
    />
  );
}
