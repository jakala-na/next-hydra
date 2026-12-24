import { CatalogAssignmentInput } from "@repo/commerce-core/domain/catalog-assignment";
import { CustomerInput } from "@repo/commerce-core/domain/customer";
import { CustomerIdentityLinkInput } from "@repo/commerce-core/domain/customer-identity-link";
import {
  AssortmentInput,
  CatalogPriceListInput,
  CompanyPricingGroupInput,
} from "@repo/commerce-core/domain/pricing";

/** Models are shared with runtime domain code; source files remain independent. */
export const commerceInputModels = {
  assortments: AssortmentInput,
  "catalog-assignments": CatalogAssignmentInput,
  "customer-identity-links": CustomerIdentityLinkInput,
  customers: CustomerInput,
  "price-lists": CatalogPriceListInput,
  "pricing-groups": CompanyPricingGroupInput,
} as const;
