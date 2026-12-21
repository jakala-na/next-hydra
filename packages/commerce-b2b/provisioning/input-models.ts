import {
  BusinessUnitSourceInput,
  BusinessUnitMembershipSourceInput,
  BusinessUnitCatalogAssignmentSourceInput,
} from "./source-inputs";

export const b2bInputModels = {
  "business-unit-catalog-assignments": BusinessUnitCatalogAssignmentSourceInput,
  "business-unit-memberships": BusinessUnitMembershipSourceInput,
  "business-units": BusinessUnitSourceInput,
} as const;
