import { NextCommerce } from "@repo/commerce-b2b/bindings";
import {
  listOrders as listCompanyOrders,
  findOrderDetail as findCompanyOrderDetail,
} from "@repo/commerce-b2b/orders/programs";
import {
  OrderDetailPage as Detail,
  OrderListingPage as Listing,
} from "@repo/commerce-core/orders/pages";
import type { OrderSearchParams } from "@repo/commerce-core/orders/pages";
import { presentOrderRead } from "@repo/commerce-core/orders/presentation";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";

import {
  listOrders as listCustomerOrders,
  findOrderDetail as findCustomerOrderDetail,
} from "./programs";

/** Installed only with the existing complete, blended purchasing composition. */
export const OrderListingPage = ({
  locale,
  searchParams,
}: {
  readonly locale: Locale;
  readonly searchParams: OrderSearchParams;
}) => (
  <Listing
    mode="company"
    locale={locale}
    searchParams={searchParams}
    load={async (input) =>
      await NextCommerce.runPromise(
        Effect.gen(function* () {
          const { principal } = yield* CommerceContext;
          return yield* principal._tag === "B2CPurchasingPrincipal"
            ? listCustomerOrders(input)
            : listCompanyOrders(input);
        }).pipe(NextCommerce.provideContext(locale), presentOrderRead)
      )
    }
  />
);
export const OrderDetailPage = ({
  locale,
  orderId,
  searchParams,
}: {
  readonly locale: Locale;
  readonly orderId: string;
  readonly searchParams: OrderSearchParams;
}) => (
  <Detail
    mode="company"
    locale={locale}
    orderId={orderId}
    searchParams={searchParams}
    load={async (input) =>
      await NextCommerce.runPromise(
        Effect.gen(function* () {
          const { principal } = yield* CommerceContext;
          return yield* principal._tag === "B2CPurchasingPrincipal"
            ? findCustomerOrderDetail(input)
            : findCompanyOrderDetail(input);
        }).pipe(NextCommerce.provideContext(locale), presentOrderRead)
      )
    }
  />
);
