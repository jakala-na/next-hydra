import { companyBuyerPermissions, companyPermissions } from "./permissions";

export type CompanyRolePolicy = Readonly<Record<string, readonly string[]>>;
/** Application presets are independent of native role permission strings. */
export const companyRolePermissions = {
  admin: companyPermissions,
  approver: companyBuyerPermissions,
  buyer: companyBuyerPermissions,
} as const satisfies CompanyRolePolicy;
