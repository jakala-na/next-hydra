import type { CommerceBusinessUnitMembership } from "@repo/commerce-core/domain/commerce-account";
import type { Store } from "@repo/commerce-core/store";
import { Context } from "effect";
import type { Layer, Redacted } from "effect";

import type {
  ShopifyCustomerAccounts,
  ShopifyCustomerIdentity,
} from "../customer-account/accounts";

/** Verified request-local credentials. They are never encoded into an API response. */
export class ShopifyHttpSession extends Context.Service<
  ShopifyHttpSession,
  {
    readonly identity: ShopifyCustomerIdentity & {
      readonly accessToken: Redacted.Redacted;
    };
    readonly store: Store;
    readonly companyLocationId?: string;
    readonly memberships: readonly CommerceBusinessUnitMembership[];
    readonly mode: "b2b" | "b2c";
    readonly headers: Headers;
    readonly customerAccountsLayer: Layer.Layer<ShopifyCustomerAccounts>;
  }
>()("@repo/commerce-shopify/http/Session") {}
