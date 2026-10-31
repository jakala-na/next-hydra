import {
  CompanyProfileForbidden,
  CompanyProfileUnavailable,
} from "@repo/commerce-core/domain/company-profile";
import type { SaveCompanyProfileInput } from "@repo/commerce-core/domain/company-profile";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CompanyProfiles } from "@repo/commerce-core/services/company-profiles";
import { Effect } from "effect";

import { hasCompanyPermission } from "../permissions";

export const getCompanyProfile = Effect.fn("CustomerAccount.getCompanyProfile")(
  function* () {
    const principal = yield* CommerceContext.companyPrincipal();
    const profiles = yield* CompanyProfiles;
    return yield* profiles.get(principal);
  }
);

export const saveCompanyProfile = Effect.fn(
  "CustomerAccount.saveCompanyProfile"
)(function* (input: SaveCompanyProfileInput) {
  const principal = yield* CommerceContext.companyPrincipal();
  const allowed = yield* hasCompanyPermission("company.profile.update").pipe(
    Effect.tapError((error) => Effect.logError(error.message, error.cause)),
    Effect.mapError(
      () =>
        new CompanyProfileUnavailable({
          message: "Company access could not be verified right now.",
        })
    )
  );
  if (!allowed) {
    return yield* new CompanyProfileForbidden({
      message: "You do not have permission to edit company details.",
    });
  }
  const profiles = yield* CompanyProfiles;
  return yield* profiles.save(principal, input);
});
