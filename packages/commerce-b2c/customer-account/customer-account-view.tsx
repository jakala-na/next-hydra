import type { AddressBookEntry } from "@repo/commerce-core/domain/address-book";
import type { CommerceCustomerProfile } from "@repo/commerce-core/domain/commerce-account";
import { CustomerArea } from "@repo/design-system/components/layout/customer-area";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@repo/design-system/components/ui/card";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Redacted } from "effect";

import type { CustomerAccountAction } from "./action-contract";
import { CustomerAddressForm, CustomerProfileForm } from "./forms";

export const CustomerAccountView = async ({
  locale,
  profile,
  addresses,
  addressReference,
  saveProfile,
  saveAddress,
}: {
  readonly locale: Locale;
  readonly profile: CommerceCustomerProfile;
  readonly addresses: readonly AddressBookEntry[];
  readonly addressReference: string;
  readonly saveProfile: CustomerAccountAction;
  readonly saveAddress: CustomerAccountAction;
}) => {
  const t = await getTranslations({ locale, namespace: "web.customerAccount" });
  const navigation = await getTranslations({
    locale,
    namespace: "web.customerArea.navigation",
  });
  return (
    <CustomerArea
      accountLabel={t("label")}
      description={t("description")}
      title={t("title")}
      navigation={[
        {
          current: true,
          href: `/${locale}/account`,
          label: navigation("accountManagement"),
        },
        { href: "#addresses", label: navigation("addresses") },
        { label: navigation("orders"), statusLabel: navigation("comingSoon") },
      ]}
    >
      <div className="grid gap-6">
        <CustomerProfileForm
          action={saveProfile}
          profile={{
            email:
              profile.email === undefined ? "" : Redacted.value(profile.email),
            firstName:
              profile.firstName === undefined
                ? ""
                : Redacted.value(profile.firstName),
            lastName:
              profile.lastName === undefined
                ? ""
                : Redacted.value(profile.lastName),
          }}
        />
        <section className="grid gap-6" id="addresses">
          <Card>
            <CardHeader>
              <CardTitle>{t("addressesTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              {addresses.length === 0 ? (
                <p className="text-muted-foreground">{t("noAddresses")}</p>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2">
                  {addresses.map(({ reference, address }) => (
                    <li key={reference}>
                      <address className="rounded-md border p-4 not-italic">
                        <p>{address.addressLine1}</p>
                        {address.addressLine2 ? (
                          <p>{address.addressLine2}</p>
                        ) : null}
                        <p>
                          {address.city}, {address.region} {address.postalCode}
                        </p>
                        <p>{address.country}</p>
                      </address>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <CustomerAddressForm
            action={saveAddress}
            reference={addressReference}
          />
        </section>
      </div>
    </CustomerArea>
  );
};
