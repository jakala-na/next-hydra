import type { NextServer } from "@repo/actions/next-server";
import type { PermissionAdapter } from "@repo/auth-contract/permissions";
import type { AuthSessionAdapter } from "@repo/auth-contract/session";
import { CompanyMemberRemovalRecords } from "@repo/commerce-b2b/services/company-member-removal-records";
import "server-only";
import { CustomerAccountMembers } from "@repo/commerce-b2b/services/customer-account-members";
/* oxlint-disable promise/prefer-await-to-callbacks, promise/prefer-await-to-then -- Effect combinators use callback APIs to transform Effect values. */
import type {
  CommerceRequestProvisionError,
  CommerceRequestLayerServices,
  CommerceRequestServices,
  CommerceStableServices,
} from "@repo/commerce-checkout/runtime";
import { CommerceAccountUnavailable } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceCompanyMemberships } from "@repo/commerce-core/services/commerce-company-memberships";
import type { CustomerProfiles } from "@repo/commerce-core/services/customer-profiles";
import { toError } from "@repo/errors/boundary";
import type { Locale } from "@repo/i18n/types";
import { Effect, Layer, Schema } from "effect";

import { Actions } from "./actions";
import { AppRuntime, CommerceApp } from "./app-runtime";
import { nextCommerceRequest } from "./commerce-request";
import type { NextCommerceRequestOptions } from "./commerce-request";
import type { CurrentAuth } from "./current-auth-api";
import type { NextRequestApi } from "./next-request";

export { CommerceApp } from "./app-runtime";
export { Actions } from "./actions";
export {
  makeCommerceRequest,
  makeNextCommerceRequest,
  type NextCommerceRequestOptions,
} from "./commerce-request";

type CommerceRuntimeServices =
  | PermissionAdapter
  | CommerceStableServices
  | AuthSessionAdapter
  | CustomerProfiles
  | CommerceCompanyMemberships
  | CompanyMemberRemovalRecords
  | CustomerAccountMembers
  | CurrentAuth
  | NextServer
  | NextRequestApi;

export type NextCommerceRequestError = CommerceRequestProvisionError;

const toCommerceBoundaryError = (cause: unknown) =>
  toError(cause, "The Commerce request failed.");

const logCommerceRequestCause = (error: CommerceAccountUnavailable) =>
  Effect.logError(error.message, error.cause ?? error).pipe(
    Effect.annotateLogs({
      "commerce.error.tag": error._tag,
    })
  );

const provide =
  (locale: Locale, options?: NextCommerceRequestOptions) =>
  <A, E>(
    program: Effect.Effect<
      A,
      E,
      | CommerceRequestServices
      | CommerceStableServices
      | CommerceCompanyMemberships
      | CompanyMemberRemovalRecords
      | CustomerAccountMembers
      | PermissionAdapter
    >
  ): Effect.Effect<
    A,
    E | CommerceRequestProvisionError,
    CommerceRuntimeServices
  > =>
    Effect.gen(function* () {
      const companyMemberships = yield* CommerceCompanyMemberships;
      const customerAccountMembers = yield* CustomerAccountMembers;
      const companyMemberRemovalRecords = yield* CompanyMemberRemovalRecords;
      const request = yield* nextCommerceRequest(locale, options);

      return yield* program.pipe(
        Effect.provideService(CommerceCompanyMemberships, companyMemberships),
        Effect.provideService(CustomerAccountMembers, customerAccountMembers),
        Effect.provideService(
          CompanyMemberRemovalRecords,
          companyMemberRemovalRecords
        ),
        CommerceApp.provide(request)
      );
    }).pipe(
      Effect.tapError((error) =>
        Schema.is(CommerceAccountUnavailable)(error)
          ? logCommerceRequestCause(error)
          : Effect.void
      )
    );

export const CommerceActions = Actions.provide(
  ({
    locale,
  }): Layer.Layer<
    CommerceRequestLayerServices,
    CommerceRequestProvisionError,
    CommerceStableServices | CurrentAuth | NextRequestApi
  > =>
    Layer.unwrap(
      nextCommerceRequest(locale).pipe(
        Effect.tapError((error) =>
          Schema.is(CommerceAccountUnavailable)(error)
            ? logCommerceRequestCause(error)
            : Effect.void
        ),
        Effect.map((request) =>
          CommerceApp.requestLayer(request).pipe(
            Layer.tapError((error) =>
              Schema.is(CommerceAccountUnavailable)(error)
                ? logCommerceRequestCause(error)
                : Effect.void
            )
          )
        )
      )
    )
);

export const NextCommerce = {
  provide,
  provideAddressBook: CommerceApp.provideAddressBook,
  runPromise: async <A, E>(
    program: Effect.Effect<A, E, CommerceRuntimeServices>
  ) =>
    await AppRuntime.runPromise(
      program.pipe(
        Effect.mapError(toCommerceBoundaryError),
        Effect.catchDefect((defect) =>
          Effect.die(toCommerceBoundaryError(defect))
        )
      )
    ),
};
