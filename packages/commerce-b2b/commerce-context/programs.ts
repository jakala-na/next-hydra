import { NextRequestApi } from "@repo/actions/next-request";
import { NextServer } from "@repo/actions/next-server";
import { AuthSessionAdapter } from "@repo/auth-contract/session";
import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import { AuthUserId } from "@repo/commerce-core/domain/commerce-request-context";
import { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import { resolveStore, CommerceLocale } from "@repo/commerce-core/store";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";

import {
  BUSINESS_UNIT_COOKIE_NAME,
  BUSINESS_UNIT_COOKIE_OPTIONS,
} from "./business-unit-cookie";

export const selectCompanyProgram = Effect.fn(
  "CompanyPurchasing.selectCompany"
)(function* (businessUnitId: string) {
  const request = yield* NextRequestApi;
  const locale = yield* request.getLocale();
  const auth = yield* AuthSessionAdapter;
  const session = yield* auth.read;
  if (!session.user) {
    return;
  }
  const accounts = yield* CommerceBuyerAccounts;
  const customerId = yield* accounts.getCustomerIdByAuthUserId(
    AuthUserId.make(session.user.id)
  );
  const memberships =
    yield* accounts.listBusinessUnitMembershipsForCustomerInStore(
      customerId,
      resolveStore({ locale: CommerceLocale.make(locale) })
    );
  if (
    !memberships.some(
      (membership) => membership.businessUnitId === businessUnitId
    )
  ) {
    return;
  }
  const cookies = yield* request.getCookies();
  yield* Effect.sync(() => {
    cookies.set(
      BUSINESS_UNIT_COOKIE_NAME,
      CommerceBusinessUnitId.make(businessUnitId),
      BUSINESS_UNIT_COOKIE_OPTIONS
    );
  });
  const next = yield* NextServer;
  yield* next.refresh();
});

/** Distinguish guest purchasing from a signed-in buyer without a verified company. */
export const companyNavigationProgram = (locale: Locale) =>
  Effect.gen(function* () {
    const auth = yield* AuthSessionAdapter;
    const session = yield* auth.read;
    if (!session.user) {
      return { _tag: "Guest" } as const;
    }
    const accounts = yield* CommerceBuyerAccounts;
    const customerId = yield* accounts.getCustomerIdByAuthUserId(
      AuthUserId.make(session.user.id)
    );
    const memberships =
      yield* accounts.listBusinessUnitMembershipsForCustomerInStore(
        customerId,
        resolveStore({ locale: CommerceLocale.make(locale) })
      );
    if (!memberships.length) {
      return undefined;
    }
    const request = yield* NextRequestApi;
    const cookies = yield* request.getCookies();
    const selected = cookies.get(BUSINESS_UNIT_COOKIE_NAME)?.value;
    return {
      _tag: "Company" as const,
      memberships,
      selected:
        selected === undefined
          ? memberships[0]?.businessUnitId
          : memberships.find(
              ({ businessUnitId }) => businessUnitId === selected
            )?.businessUnitId,
    };
  }).pipe(
    Effect.catchTags({
      CommerceAccountUnavailable: () => Effect.void,
      CommerceCustomerIdNotFound: () => Effect.void,
    })
  );
