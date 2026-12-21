import { identityRoleAssignmentsLayer } from "@repo/auth/identity-roles";
import { identityUsersLayer } from "@repo/auth/identity-users";
import {
  companyMemberIdentityProjectionLayer,
  invitationsLayer,
} from "@repo/auth/invitations";
import { commerceAccountsLayer } from "@repo/commerce-provider/commerce-accounts";
import { withCompanyMemberIdentityProjection } from "@repo/commerce-provider/registration";
import { layerRegistrationEmails } from "@repo/company-registration";
import { RegistrationMarketPolicy } from "@repo/company-registration/services/registration-market-policy";
import { VatValidator } from "@repo/company-registration/services/vat-validator";
import { layerResendEmailProvider } from "@repo/email/resend-provider";
import { sentryEffectTelemetryLayer } from "@repo/observability/effect";
import { Layer } from "effect";

import { env } from "../../env";
import { registrationRepositoryLayer } from "./repository-runtime";

const registrationEmailsLayer = layerRegistrationEmails({
  approverEmail: env.REGISTRATION_APPROVER_EMAIL,
  reviewUrl: env.REGISTRATION_REVIEW_URL,
  webUrl: env.NEXT_PUBLIC_WEB_URL,
}).pipe(Layer.provide(layerResendEmailProvider));

const registrationInvitationsLayer = invitationsLayer.pipe(
  Layer.provide(registrationRepositoryLayer)
);

export const registrationLayer = registrationRepositoryLayer.pipe(
  Layer.provideMerge(commerceAccountsLayer),
  Layer.provideMerge(identityUsersLayer),
  Layer.provideMerge(
    withCompanyMemberIdentityProjection(
      companyMemberIdentityProjectionLayer,
      identityRoleAssignmentsLayer
    )
  ),
  Layer.provideMerge(registrationInvitationsLayer),
  Layer.provideMerge(RegistrationMarketPolicy.layerDefault),
  Layer.provideMerge(
    VatValidator.layerMemoryFrom({
      invalidVatIds: ["INVALID-VAT", "VAT-INVALID", "000"],
    })
  ),
  Layer.provideMerge(registrationEmailsLayer),
  Layer.provideMerge(sentryEffectTelemetryLayer)
);
