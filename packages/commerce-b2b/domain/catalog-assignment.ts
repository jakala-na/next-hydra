import { CatalogAssignmentInput } from "@repo/commerce-core/domain/catalog-assignment";
import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import { Schema } from "effect";

export const BusinessUnitCatalogAssignmentInput = Schema.Struct({
  ...CatalogAssignmentInput.fields,
  businessUnitId: CommerceBusinessUnitId,
});
export type BusinessUnitCatalogAssignmentInput =
  typeof BusinessUnitCatalogAssignmentInput.Type;

export const BusinessUnitCatalogAssignment = BusinessUnitCatalogAssignmentInput;
export type BusinessUnitCatalogAssignment =
  typeof BusinessUnitCatalogAssignment.Type;
