import type { NextRequestApi } from "@repo/actions/next-request";
import { unconfiguredNextCommerceBinding } from "@repo/commerce-core/runtime/bindings";
import type {
  CommerceBaseRequestServices,
  CommerceBaseStableServices,
} from "@repo/commerce-core/runtime/make-commerce-base-app";

import type { CommercetoolsCheckoutClient } from "./client";

/** Replaced by the provider checkout recipe's application composition. */
export const { CommerceActions, NextCommerce } =
  unconfiguredNextCommerceBinding<
    CommerceBaseRequestServices,
    CommerceBaseStableServices | CommercetoolsCheckoutClient | NextRequestApi
  >();
