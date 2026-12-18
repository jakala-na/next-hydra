import { authCapabilities } from "@repo/auth/capabilities";
import { organizationRegistrationReviewAccessLayer } from "@repo/company-registration/admin/review-access";
import { makeRegistrationReviewLayer } from "@repo/company-registration/http/handler";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";

import {
  adminAuthenticationLayer,
  adminIdentityUsersLayer,
} from "../auth/admin-runtime";
import { onboardingUnavailable, registrationRuntime } from "./http";

export const registrationReview = authCapabilities.registrationOnboarding
  ? makeRegistrationReviewLayer({
      layer: registrationRuntime,
      reviewerAccessLayer: organizationRegistrationReviewAccessLayer.pipe(
        Layer.provide(adminAuthenticationLayer),
        Layer.provide(adminIdentityUsersLayer)
      ),
    })
  : Layer.merge(
      HttpRouter.add("*", "/api/admin/registrations", onboardingUnavailable),
      HttpRouter.add("*", "/api/admin/registrations/*", onboardingUnavailable)
    );
