import { Address } from "@repo/commerce-core/domain/address";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceBusinessUnitLabel,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import { StoreKey } from "@repo/commerce-core/store";
import { Schema } from "effect";

export const BusinessUnitDetails = Schema.Struct({
  billingAddress: Schema.optionalKey(Address),
  key: CommerceBusinessUnitKey,
  label: CommerceBusinessUnitLabel,
  shippingAddress: Schema.optionalKey(Address),
  storeKeys: Schema.NonEmptyArray(StoreKey).check(Schema.isUnique()),
});
export type BusinessUnitDetails = typeof BusinessUnitDetails.Type;

export const BusinessUnitInput = Schema.Struct({
  ...BusinessUnitDetails.fields,
  parentId: Schema.optionalKey(CommerceBusinessUnitId),
});
export type BusinessUnitInput = typeof BusinessUnitInput.Type;

export const BusinessUnit = Schema.Struct({
  ...BusinessUnitInput.fields,
  businessUnitId: CommerceBusinessUnitId,
});
export type BusinessUnit = typeof BusinessUnit.Type;

/** Membership is distinct from application Permission Grants and native roles. */
export const BusinessUnitMembershipInput = Schema.Struct({
  businessUnitId: CommerceBusinessUnitId,
  customerId: CommerceCustomerId,
});
export type BusinessUnitMembershipInput =
  typeof BusinessUnitMembershipInput.Type;
export const BusinessUnitMembership = BusinessUnitMembershipInput;
export type BusinessUnitMembership = typeof BusinessUnitMembership.Type;
