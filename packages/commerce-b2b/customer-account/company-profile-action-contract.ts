import { makeDisplayActionResultSchema } from "@repo/actions";
import type { CompanyProfileFailure } from "@repo/commerce-core/domain/company-profile";
import { definePublicError } from "@repo/errors";
import { Schema } from "effect";

const forbidden = definePublicError({
  category: "forbidden",
  code: "companyProfile.forbidden",
  fields: {},
  recovery: "request_access",
  status: 403,
  tag: "CompanyProfileForbidden",
});
const changed = definePublicError({
  category: "conflict",
  code: "companyProfile.changed",
  fields: {},
  recovery: "refresh",
  status: 409,
  tag: "CompanyProfileChanged",
});
const unavailable = definePublicError({
  category: "unavailable",
  code: "companyProfile.unavailable",
  fields: {},
  recovery: "retry",
  status: 503,
  tag: "CompanyProfileUnavailable",
});
const unknown = definePublicError({
  category: "unavailable",
  code: "companyProfile.writeOutcomeUnknown",
  fields: {},
  recovery: "refresh",
  status: 503,
  tag: "CompanyProfileWriteOutcomeUnknown",
});
export const CompanyProfileActionFailure = Schema.Union([
  forbidden.schema,
  changed.schema,
  unavailable.schema,
  unknown.schema,
]);
export const toCompanyProfileActionFailure = (
  error: CompanyProfileFailure
): typeof CompanyProfileActionFailure.Type => {
  switch (error._tag) {
    case "CompanyProfileForbidden": {
      return forbidden.make({ message: error.message });
    }
    case "CompanyProfileChanged": {
      return changed.make({ message: error.message });
    }
    case "CompanyProfileUnavailable": {
      return unavailable.make({ message: error.message });
    }
    case "CompanyProfileWriteOutcomeUnknown": {
      return unknown.make({ message: error.message });
    }
    default: {
      return error satisfies never;
    }
  }
};

export const CompanyProfileActionResult = makeDisplayActionResultSchema(
  Schema.Null,
  CompanyProfileActionFailure
);
export type CompanyProfileActionResult =
  typeof CompanyProfileActionResult.Encoded;
export type CompanyProfileAction = (
  previous: CompanyProfileActionResult | null,
  input: FormData
) => Promise<CompanyProfileActionResult>;
