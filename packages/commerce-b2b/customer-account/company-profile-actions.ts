"use server";

import { CommerceActions } from "@repo/commerce-b2b/bindings";
import {
  SaveCompanyProfileInput,
  CompanyProfileFailure,
  CompanyProfileUnavailable,
} from "@repo/commerce-core/domain/company-profile";
import type { NextCommerceRequestError } from "@repo/commerce-core/runtime/bindings";
import { getTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n/types";
import { Effect, Schema } from "effect";
import { revalidatePath } from "next/cache";

import type { CompanyProfileActionResult } from "./company-profile-action-contract";
import {
  CompanyProfileActionFailure,
  toCompanyProfileActionFailure,
} from "./company-profile-action-contract";
import { saveCompanyProfile } from "./company-profile-programs";

const action = CommerceActions.procedure("CustomerAccount.saveCompanyProfile")
  .input(Schema.fromFormData(SaveCompanyProfileInput))
  .output(Schema.Null)
  .error(CompanyProfileActionFailure)
  .mapError<CompanyProfileFailure | NextCommerceRequestError>((error) =>
    toCompanyProfileActionFailure(
      Schema.is(CompanyProfileFailure)(error)
        ? error
        : new CompanyProfileUnavailable({
            message: "Company details are unavailable for this account.",
          })
    )
  )
  .handle((input) => saveCompanyProfile(input).pipe(Effect.as(null)))
  .toFormAction({
    getFailureMessage: async (
      error,
      { locale }: { readonly locale: Locale }
    ) => {
      const t = await getTranslations({
        locale,
        namespace: "web.customerArea.companyProfile",
      });
      switch (error._tag) {
        case "InputInvalid": {
          return t("invalid");
        }
        case "CompanyProfileForbidden": {
          return t("forbidden");
        }
        case "CompanyProfileChanged": {
          return t("changed");
        }
        case "CompanyProfileWriteOutcomeUnknown": {
          return t("unknown");
        }
        case "CompanyProfileUnavailable": {
          return t("unavailable");
        }
        default: {
          return error satisfies never;
        }
      }
    },
    onSuccess: (_output, { locale }) => {
      revalidatePath(`/${locale}/account/company`);
    },
  });

export const saveCompanyProfileAction = async (
  previous: CompanyProfileActionResult | null,
  input: FormData
): Promise<CompanyProfileActionResult> => await action(previous, input);
