import type { PermissionAdapter } from "@repo/auth-contract/permissions";
import type { CompanyMemberProvisioning } from "@repo/commerce-core/services/company-member-provisioning";
import type { VersionedKeyValueStore } from "@repo/versioned-store";
import { Layer } from "effect";

import { CompanyInvitationPolicy } from "./services/company-invitation-policy";
import type { CompanyMemberIdentityProjection } from "./services/company-member-identity-projection";
import { CompanyMemberInvitationRecords } from "./services/company-member-invitation-records";
import { customerAccountMembersLayer } from "./services/customer-account-members";
import type { IdentityUsers } from "./services/identity-users";
import type {
  CompanyMemberInvitations,
  InvitationDeliveries,
} from "./services/invitations";

/** Compose invitations independently of new-company registration and account administration. */
export const makeCompanyMemberInvitationLayer = <E, StorageError>({
  services,
  storage,
}: {
  readonly services: Layer.Layer<
    | CompanyMemberProvisioning
    | CompanyMemberIdentityProjection
    | CompanyMemberInvitations
    | InvitationDeliveries
    | IdentityUsers
    | PermissionAdapter,
    E
  >;
  readonly storage: Layer.Layer<VersionedKeyValueStore, StorageError>;
}) => {
  const base = Layer.mergeAll(
    services,
    CompanyInvitationPolicy.layer.pipe(Layer.provide(services)),
    CompanyMemberInvitationRecords.layerStorage.pipe(Layer.provide(storage))
  );
  return customerAccountMembersLayer.pipe(Layer.provideMerge(base));
};
