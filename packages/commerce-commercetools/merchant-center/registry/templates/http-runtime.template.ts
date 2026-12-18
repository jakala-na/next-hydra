/*{% echo imports %}*/
import { merchantCenterRegistrationReviewAccessLayer } from "@repo/commerce-provider/merchant-center/review-access";
import { makeRegistrationReviewLayer } from "@repo/company-registration/http/handler";

import { registrationRuntime } from "./http";

export const registrationReview = makeRegistrationReviewLayer({
  layer: registrationRuntime,
  reviewerAccessLayer: merchantCenterRegistrationReviewAccessLayer,
});
