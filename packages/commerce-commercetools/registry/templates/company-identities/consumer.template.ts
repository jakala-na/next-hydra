/*{% echo imports %}*/
import { start } from "workflow/api";

import { makeCompanyIdentityEventConsumer } from "./identity-events";
import { companyIdentitySyncWorkflow } from "./identity-workflow";

export const companyIdentityEventConsumer = makeCompanyIdentityEventConsumer(
  async (change) => {
    await start(companyIdentitySyncWorkflow, [change]);
  }
);
