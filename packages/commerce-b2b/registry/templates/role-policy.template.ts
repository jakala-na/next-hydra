import type { CompanyRolePolicy } from "./role-definitions";
/*{% echo imports %}*/
import { companyRolePermissions } from "./role-definitions";

export const companyRolePolicies: readonly CompanyRolePolicy[] = [
  companyRolePermissions,
  /*{% if enabled.policies %}*/
  {/*{{ slots.policies }}*/},
  /*{% endif %}*/
];
