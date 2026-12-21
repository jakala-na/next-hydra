import { authCapabilities } from "@repo/auth/capabilities";
import { makeRegistrationSubmissionLayer } from "@repo/company-registration/http/handler";
import { HttpRouter } from "effect/http";

import { apiAuthenticationLayer } from "../auth/runtime";
import { onboardingUnavailable, registrationRuntime } from "./http";

export const registrationSubmission = authCapabilities.registrationOnboarding
  ? makeRegistrationSubmissionLayer({
      customerAuthenticationLayer: apiAuthenticationLayer,
      layer: registrationRuntime,
    })
  : HttpRouter.add(
      "POST",
      "/api/storefront/registrations",
      onboardingUnavailable
    );
