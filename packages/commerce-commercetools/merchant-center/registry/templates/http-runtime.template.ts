/*{% echo imports %}*/
import { merchantCenterRegistrationReviewAccessLayer } from "@repo/commerce-provider/merchant-center/review-access";
import { makeRegistrationHttpHandler } from "@repo/company-registration/http/handler";
import { Layer } from "effect";

import { apiAuthenticationLayer } from "../auth/runtime";
import { registrationLayer } from "./runtime";
import { registrationWorkflowLayer } from "./workflow-runtime";

const registrationHttp = makeRegistrationHttpHandler({
  customerAuthenticationLayer: apiAuthenticationLayer,
  layer: registrationLayer.pipe(Layer.provideMerge(registrationWorkflowLayer)),
  reviewerAccessLayer: merchantCenterRegistrationReviewAccessLayer,
});
export const registrationHttpHandler = registrationHttp.handler;
