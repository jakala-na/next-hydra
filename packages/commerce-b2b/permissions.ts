import { AuthUserId } from "@repo/auth-contract/access-token";
import {
  defineAuthorization,
  Permissions,
} from "@repo/auth-contract/permissions";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { Effect } from "effect";

/** Application actions for company account management, independent of native roles. */
export const companyPermissions = [
  "company.orders.read",
  "company.members.invite",
  "company.members.remove",
  "company.invitations.manage",
  "company.profile.update",
] as const;

export const companyBuyerPermissions = ["company.orders.read"] as const;

export type CompanyPermission = (typeof companyPermissions)[number];
export const companyAuthorization = defineAuthorization(companyPermissions);

export const companyPermissionContext = (actor: {
  readonly authUserId: string;
  readonly businessUnitId: string;
}) => ({
  authUserId: AuthUserId.make(actor.authUserId),
  scope: { id: actor.businessUnitId, type: "business-unit" },
});

export const hasCompanyPermission = (permission: CompanyPermission) =>
  Effect.gen(function* () {
    const principal = yield* CommerceContext.companyPrincipal();
    return yield* companyAuthorization
      .has(permission)
      .pipe(
        Effect.provide(Permissions.layer(companyPermissionContext(principal)))
      );
  });
