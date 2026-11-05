import { CatalogAssignmentInput } from "@repo/commerce-core/domain/catalog-assignment";
import { CommerceBusinessUnitKey } from "@repo/commerce-core/domain/commerce-account";
import { CustomerKey } from "@repo/commerce-core/domain/customer";
import { Schema } from "effect";

import { BusinessUnitDetails } from "../domain/business-unit";

/** JSON references use keys; destinations resolve them into domain input IDs. */
export const BusinessUnitSourceInput = Schema.Struct({
  ...BusinessUnitDetails.fields,
  parentKey: Schema.optionalKey(CommerceBusinessUnitKey),
});
export type BusinessUnitSourceInput = typeof BusinessUnitSourceInput.Type;
export const BusinessUnitMembershipSourceInput = Schema.Struct({
  businessUnitKey: CommerceBusinessUnitKey,
  customerKey: CustomerKey,
  roles: Schema.NonEmptyArray(Schema.NonEmptyString).check(Schema.isUnique()),
});
export type BusinessUnitMembershipSourceInput =
  typeof BusinessUnitMembershipSourceInput.Type;
export const BusinessUnitCatalogAssignmentSourceInput = Schema.Struct({
  ...CatalogAssignmentInput.fields,
  businessUnitKey: CommerceBusinessUnitKey,
});
export type BusinessUnitCatalogAssignmentSourceInput =
  typeof BusinessUnitCatalogAssignmentSourceInput.Type;
