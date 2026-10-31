import {
  CompanyInvitationPolicy,
  CompanyMemberInvitationRecords,
  companyMemberRemovalRecordsLayerStorage,
  customerAccountMembersLayer,
} from "@repo/company-registration";
import { Config, Effect, Layer } from "effect";

import {
  commerceAccountsLayer,
  commerceCompanyMembershipsLayer,
} from "../commerce-accounts";
import {
  DEFAULT_COMPANY_MEMBER_INVITATION_CONTAINER,
  versionedKeyValueStoreLayer,
} from "../versioned-store";
import { companyProfilesLayer } from "./profiles";

const storage = (key: string, defaultContainer: string) =>
  Layer.unwrap(
    Config.String(key).pipe(
      Config.withDefault(defaultContainer),
      Effect.map((container) => versionedKeyValueStoreLayer({ container }))
    )
  );

const invitationRecords = CompanyMemberInvitationRecords.layerStorage.pipe(
  Layer.provide(
    storage(
      "COMPANY_MEMBER_INVITATION_CONTAINER",
      DEFAULT_COMPANY_MEMBER_INVITATION_CONTAINER
    )
  )
);

/** Company account capabilities; the application supplies its selected identity adapters. */
export const companyMemberManagementLayer = Layer.mergeAll(
  commerceCompanyMembershipsLayer,
  companyProfilesLayer,
  companyMemberRemovalRecordsLayerStorage.pipe(
    Layer.provide(
      storage(
        "COMPANY_MEMBER_REMOVAL_CONTAINER",
        "customer-company-member-removals"
      )
    )
  ),
  customerAccountMembersLayer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        commerceAccountsLayer,
        invitationRecords,
        CompanyInvitationPolicy.layer
      )
    )
  )
);
