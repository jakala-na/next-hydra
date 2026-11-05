/*{% echo imports %}*/
import type { CompanyIdentityChange } from "./identity-events";
import { syncCompanyIdentity } from "./identity-workflow-steps";

export async function companyIdentitySyncWorkflow(
  change: CompanyIdentityChange
) {
  "use workflow";
  await syncCompanyIdentity(change);
}
