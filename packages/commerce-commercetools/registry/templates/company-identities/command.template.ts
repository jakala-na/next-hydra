/*{% echo imports %}*/
import { identityRoleAssignmentsLayer } from "@repo/auth/identity-roles";
import type { ConfigProvider, Effect } from "effect";

import { createCompanyIdentitiesCommand } from "./commands/company-identities";

export const createCompanyIdentitySyncCommand = <E, R>(
  provider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>
) => createCompanyIdentitiesCommand(provider, identityRoleAssignmentsLayer);
