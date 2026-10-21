"use client";

import {
  Alert,
  AlertDescription,
} from "@repo/design-system/components/ui/alert";
import { Button } from "@repo/design-system/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@repo/design-system/components/ui/card";
import { Input } from "@repo/design-system/components/ui/input";
import { Label } from "@repo/design-system/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/design-system/components/ui/select";
import { useLocale, useTranslations } from "@repo/i18n";
import { ISO_COUNTRY_CODES } from "@repo/i18n/countries";
import { useActionState, useId, useState } from "react";
import type { ReactNode } from "react";

import type { CustomerAccountAction } from "./action-contract";

export interface CustomerProfileValues {
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
}

export const ProfileFields = ({
  email,
  firstName,
  lastName,
}: CustomerProfileValues) => {
  const t = useTranslations("web.registration.form.fields");
  const id = useId();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="grid gap-2">
        <Label htmlFor={`${id}-first`}>{t("firstName.label")}</Label>
        <Input
          autoComplete="given-name"
          defaultValue={firstName}
          id={`${id}-first`}
          maxLength={80}
          name="firstName"
          required
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${id}-last`}>{t("lastName.label")}</Label>
        <Input
          autoComplete="family-name"
          defaultValue={lastName}
          id={`${id}-last`}
          maxLength={80}
          name="lastName"
          required
        />
      </div>
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor={`${id}-email`}>{t("email.label")}</Label>
        <Input
          autoComplete="email"
          id={`${id}-email`}
          readOnly
          type="email"
          value={email}
        />
      </div>
    </div>
  );
};

export const AddressFields = ({
  reference,
}: {
  readonly reference: string;
}) => {
  const t = useTranslations("web.registration.form.fields");
  const locale = useLocale();
  const displayNames = new Intl.DisplayNames([locale], { type: "region" });
  const defaultCountry = locale.split("-")[1] ?? "US";
  const [country, setCountry] = useState(defaultCountry);
  const id = useId();
  const fields = [
    {
      autoComplete: "address-line1",
      label: t("streetAddress.label"),
      maxLength: 120,
      name: "addressLine1",
      required: true,
    },
    {
      autoComplete: "address-line2",
      label: t("addressLine2.label"),
      maxLength: 120,
      name: "addressLine2",
      required: false,
    },
    {
      autoComplete: "postal-code",
      label: t("postalCode.label"),
      maxLength: 32,
      name: "postalCode",
      required: true,
    },
    {
      autoComplete: "address-level2",
      label: t("city.label"),
      maxLength: 80,
      name: "city",
      required: true,
    },
    {
      autoComplete: "address-level1",
      label: t(
        ["US", "CA"].includes(country)
          ? "region.requiredLabel"
          : "region.optionalLabel"
      ),
      maxLength: 80,
      name: "region",
      required: ["US", "CA"].includes(country),
    },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <input name="reference" type="hidden" value={reference} />
      {fields.map((field) => (
        <div className="grid gap-2" key={field.name}>
          <Label htmlFor={`${id}-${field.name}`}>{field.label}</Label>
          <Input
            autoComplete={field.autoComplete}
            id={`${id}-${field.name}`}
            maxLength={field.maxLength}
            name={field.name}
            required={field.required}
          />
        </div>
      ))}
      <div className="grid gap-2">
        <Label htmlFor={`${id}-country`}>{t("country.label")}</Label>
        <Select
          name="country"
          onValueChange={setCountry}
          value={country}
          required
        >
          <SelectTrigger className="w-full" id={`${id}-country`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ISO_COUNTRY_CODES.map((code) => ({
              code,
              label: displayNames.of(code) ?? code,
            }))
              // oxlint-disable-next-line unicorn/no-array-sort -- This newly allocated list targets ES2022, which has no toSorted API.
              .sort((left, right) => left.label.localeCompare(right.label))
              .map(({ code, label }) => (
                <SelectItem key={code} value={code}>
                  {label}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
};

export const AccountForm = ({
  action,
  children,
  title,
  submitLabel,
}: {
  readonly action: CustomerAccountAction;
  readonly children: ReactNode;
  readonly title: string;
  readonly submitLabel: string;
}) => {
  const [result, formAction, pending] = useActionState(action, null);
  const t = useTranslations("web.customerAccount");
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="grid gap-6">
          {result?._tag === "Failure" ? (
            <Alert role="alert" variant="destructive">
              <AlertDescription>
                {result.failure.displayMessage}
              </AlertDescription>
            </Alert>
          ) : null}
          {result?._tag === "Success" ? (
            <p role="status">{t("saved")}</p>
          ) : null}
          {children}
          <Button
            className="justify-self-start"
            disabled={pending}
            type="submit"
          >
            {pending ? t("saving") : submitLabel}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};

export const CustomerProfileForm = ({
  action,
  profile,
}: {
  readonly action: CustomerAccountAction;
  readonly profile: CustomerProfileValues;
}) => {
  const t = useTranslations("web.customerAccount");
  return (
    <AccountForm
      action={action}
      submitLabel={t("saveProfile")}
      title={t("profileTitle")}
    >
      <ProfileFields {...profile} />
    </AccountForm>
  );
};

export const CustomerAddressForm = ({
  action,
  reference,
}: {
  readonly action: CustomerAccountAction;
  readonly reference: string;
}) => {
  const t = useTranslations("web.customerAccount");
  return (
    <AccountForm
      action={action}
      submitLabel={t("saveAddress")}
      title={t("addAddress")}
    >
      <AddressFields reference={reference} />
    </AccountForm>
  );
};
