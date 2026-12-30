import "server-only";
import { NextCommerce } from "@repo/commerce-b2b/bindings";
import type { CommerceBusinessUnitMembership } from "@repo/commerce-core/domain/commerce-account";
import { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { BusinessUnitSwitcher as BusinessUnitSwitcherView } from "@repo/design-system/components/layout/business-unit-switcher";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";

interface BusinessUnitSwitcherProps {
  readonly locale: Locale;
  readonly onSelectB2CPurchasing?: () => Promise<void>;
  readonly onSwitchBusinessUnit: (businessUnitId: string) => Promise<void>;
}

type BusinessUnitSwitcherData = {
  readonly currentBusinessUnitId?: string;
  readonly b2cSelected: boolean;
  readonly memberships: readonly CommerceBusinessUnitMembership[];
};

export async function companySwitcherLabels(
  locale: Locale,
  memberships: readonly CommerceBusinessUnitMembership[]
) {
  const t = await getTranslations({
    locale,
    namespace: "web.customerArea.companySwitcher",
  });
  const items = memberships.map(
    ({ businessUnitId, businessUnitLabel, roles }) => ({
      id: businessUnitId,
      label: businessUnitLabel,
      roles,
      operatingAs: t("actingAs", { name: businessUnitLabel }),
    })
  );
  return { t, items };
}

async function loadBusinessUnitSwitcherData(
  locale: Locale
): Promise<BusinessUnitSwitcherData | null> {
  try {
    const result = await NextCommerce.runPromise(
      Effect.gen(function* () {
        const context = yield* CommerceContext;
        if (context.principal._tag === "AnonymousCommercePrincipal") {
          return null;
        }

        const accounts = yield* CommerceBuyerAccounts;
        const memberships =
          yield* accounts.listBusinessUnitMembershipsForCustomerInStore(
            context.principal.customerId,
            context.store
          );

        return {
          b2cSelected: context.principal._tag === "B2CPurchasingPrincipal",
          currentBusinessUnitId:
            context.principal._tag === "CustomerCommercePrincipal"
              ? context.principal.businessUnitId
              : undefined,
          memberships,
        };
      }).pipe(
        Effect.tapError((error) =>
          Effect.logError("Failed to load Business Unit switcher", error).pipe(
            Effect.annotateLogs({ operation: "buyingContext.switcher.load" })
          )
        ),
        Effect.result,
        NextCommerce.provide(locale)
      )
    );

    if (result._tag === "Failure" || result.success === null) {
      return null;
    }

    return result.success;
  } catch (error) {
    unstable_rethrow(error);
    await Effect.runPromise(
      Effect.logError("Failed to load Business Unit switcher", error).pipe(
        Effect.annotateLogs({ operation: "buyingContext.switcher.load" })
      )
    );
    return null;
  }
}

export async function BusinessUnitSwitcher({
  locale,
  onSwitchBusinessUnit,
  onSelectB2CPurchasing,
}: BusinessUnitSwitcherProps) {
  await connection();

  const switcherData = await loadBusinessUnitSwitcherData(locale);

  if (switcherData === null) {
    return null;
  }

  const { t, items } = await companySwitcherLabels(
    locale,
    switcherData.memberships
  );
  return (
    <BusinessUnitSwitcherView
      switcherLabel={t(
        onSelectB2CPurchasing === undefined ? "switcher" : "context"
      )}
      label={
        onSelectB2CPurchasing === undefined ? t("switchUnit") : t("context")
      }
      currentBusinessUnitId={switcherData.currentBusinessUnitId}
      alternativeContext={
        onSelectB2CPurchasing === undefined
          ? undefined
          : {
              label: t("personal"),
              onSelect: onSelectB2CPurchasing,
              selected: switcherData.b2cSelected,
            }
      }
      items={items}
      onSwitchBusinessUnit={onSwitchBusinessUnit}
    />
  );
}
