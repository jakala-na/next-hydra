"use client";

import type { Address } from "@repo/commerce-core/domain/address";
import type { CompanyProfile } from "@repo/commerce-core/domain/company-profile";
import { Button } from "@repo/design-system/components/ui/button";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import { useLocale, useTranslations } from "@repo/i18n";
import { ISO_COUNTRY_CODES } from "@repo/i18n/countries";
import { useActionState, useId } from "react";

import type { CompanyProfileAction } from "./company-profile-action-contract";

function AddressFields({
  kind,
  address,
}: {
  readonly kind: "shippingAddress" | "billingAddress";
  readonly address: Address | undefined;
}) {
  const id = useId();
  const t = useTranslations("web.registration.form.fields");
  const locale = useLocale();
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const fields = [
    ["addressLine1", "streetAddress", true],
    ["addressLine2", "addressLine2", false],
    ["city", "city", true],
    ["postalCode", "postalCode", true],
    ["region", "region", false],
  ] as const;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map(([name, label, required]) => (
        <div className="grid gap-2" key={name}>
          <Label htmlFor={`${id}-${name}`}>
            {label === "region"
              ? t("region.optionalLabel")
              : t(`${label}.label`)}
          </Label>
          <Input
            id={`${id}-${name}`}
            name={`${kind}[${name}]`}
            defaultValue={address?.[name] ?? ""}
            required={required}
            maxLength={255}
          />
        </div>
      ))}
      <div className="grid gap-2">
        <Label htmlFor={`${id}-country`}>{t("country.label")}</Label>
        <select
          className="h-9 rounded-md border bg-background px-3 text-sm"
          id={`${id}-country`}
          name={`${kind}[country]`}
          defaultValue={address?.country ?? ""}
          required
        >
          <option value="">{t("country.placeholder")}</option>
          {ISO_COUNTRY_CODES.map((country) => (
            <option key={country} value={country}>
              {names.of(country)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function CompanyProfileForm({
  profile,
  canEdit,
  save,
}: {
  readonly profile: CompanyProfile;
  readonly canEdit: boolean;
  readonly save: CompanyProfileAction;
}) {
  const t = useTranslations("web.customerArea.companyProfile");
  const fields = useTranslations("web.registration.form.fields");
  const id = useId();
  const [result, action, pending] = useActionState(save, null);
  const failure = result?._tag === "Failure" ? result.failure : undefined;
  const needsRefresh =
    failure?.error._tag === "CompanyProfileChanged" ||
    failure?.error._tag === "CompanyProfileWriteOutcomeUnknown";
  return (
    <form action={action} className="grid gap-6">
      <input type="hidden" name="revision" value={profile.revision} />
      <p className="text-sm text-muted-foreground">{profile.companyName}</p>
      {canEdit ? null : <p>{t("readOnly")}</p>}
      {failure ? <p role="alert">{failure.displayMessage}</p> : null}
      {needsRefresh ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            window.location.reload();
          }}
        >
          {t("refresh")}
        </Button>
      ) : null}
      <fieldset
        disabled={!canEdit || pending || needsRefresh}
        className="grid gap-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-name`}>{t("name")}</Label>
            <Input
              id={`${id}-name`}
              name="name"
              defaultValue={profile.name}
              maxLength={255}
              required
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-phone`}>
              {fields("companyPhone.label")}
            </Label>
            <Input
              id={`${id}-phone`}
              name="phone"
              defaultValue={profile.phone ?? ""}
              type="tel"
              maxLength={100}
            />
          </div>
        </div>
        <section className="grid gap-4">
          <h2 className="font-semibold">{t("shipping")}</h2>
          <AddressFields
            kind="shippingAddress"
            address={profile.shippingAddress}
          />
        </section>
        <section className="grid gap-4">
          <h2 className="font-semibold">{t("billing")}</h2>
          <AddressFields
            kind="billingAddress"
            address={profile.billingAddress}
          />
        </section>
        {canEdit ? (
          <Button className="w-fit" type="submit">
            {pending ? t("saving") : t("save")}
          </Button>
        ) : null}
      </fieldset>
    </form>
  );
}
