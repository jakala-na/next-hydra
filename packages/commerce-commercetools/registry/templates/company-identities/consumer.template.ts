/*{% echo imports %}*/
import { start } from "workflow/api";

// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Builds an event consumer, not a service.
import { makeCompanyIdentityEventConsumer } from "./identity-events";
import { companyIdentitySyncWorkflow } from "./identity-workflow";

export const companyIdentityEventConsumer = makeCompanyIdentityEventConsumer(
  async (change) => {
    await start(companyIdentitySyncWorkflow, [change]);
  }
);
