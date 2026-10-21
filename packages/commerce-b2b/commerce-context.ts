import type { CommerceBusinessUnitMembership } from "@repo/commerce-core/domain/commerce-account";
import {
  AnonymousCommerceContextRequest,
  AnonymousCommercePrincipal,
  CommerceRequestContextNotFound,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import type {
  CommerceContextRequest,
  CommercePrincipal,
  CustomerCommerceContextRequest,
} from "@repo/commerce-core/domain/commerce-request-context";
import { CommerceAccounts } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { Effect, Layer } from "effect";

const noBuyingContext = () =>
  new CommerceRequestContextNotFound({
    message:
      "A verified Business Unit Buying Context does not exist for this customer and Store",
    reason: "noBuyingContext",
  });

const selectBusinessUnit = (
  memberships: readonly CommerceBusinessUnitMembership[],
  requestedBusinessUnitId:
    | CustomerCommerceContextRequest["businessUnitId"]
    | undefined
) => {
  const selectedMembership =
    requestedBusinessUnitId === undefined
      ? undefined
      : memberships.find(
          ({ businessUnitId }) => businessUnitId === requestedBusinessUnitId
        );

  return selectedMembership ?? memberships[0];
};

/** Resolve a company buyer using verified, Store-eligible memberships. */
export const companyCommerceContextLayer = (request: CommerceContextRequest) =>
  Layer.effect(
    CommerceContext,
    Effect.gen(function* () {
      if (request._tag === "B2CPurchasingContextRequest") {
        return yield* noBuyingContext();
      }
      const accounts = yield* CommerceAccounts;
      const principal: CommercePrincipal =
        request instanceof AnonymousCommerceContextRequest
          ? new AnonymousCommercePrincipal(
              request.anonymousCartId === undefined
                ? {}
                : { anonymousCartId: request.anonymousCartId }
            )
          : yield* Effect.gen(function* () {
              const customerId = yield* accounts
                .getCustomerIdByAuthUserId(request.authUserId)
                .pipe(
                  Effect.catchTag(
                    "CommerceCustomerIdNotFound",
                    () =>
                      new CommerceRequestContextNotFound({
                        message:
                          "Commerce customer mapping does not exist for the authenticated user",
                        reason: "noCustomerMapping",
                      })
                  )
                );
              const memberships =
                yield* accounts.listBusinessUnitMembershipsForCustomerInStore(
                  customerId,
                  request.store.storeKey
                );
              const businessUnit = selectBusinessUnit(
                memberships,
                request.businessUnitId
              );
              if (businessUnit === undefined) {
                return yield* noBuyingContext();
              }

              return new CustomerCommercePrincipal({
                authUserId: request.authUserId,
                businessUnitId: businessUnit.businessUnitId,
                businessUnitKey: businessUnit.businessUnitKey,
                customerId,
                roles: businessUnit.roles,
              });
            });
      const customerPrincipal: Effect.Effect<
        CustomerCommercePrincipal,
        CommerceRequestContextNotFound
      > =
        principal instanceof CustomerCommercePrincipal
          ? Effect.succeed(principal)
          : Effect.fail(
              new CommerceRequestContextNotFound({
                message:
                  "The current Commerce Context does not have an authenticated customer",
                reason: "noPrincipal",
              })
            );

      return CommerceContext.of({
        customerPrincipal: () => customerPrincipal,
        customerProfile: () =>
          customerPrincipal.pipe(
            Effect.flatMap((resolvedCustomerPrincipal) =>
              accounts.getCustomerProfile(resolvedCustomerPrincipal.customerId)
            )
          ),
        principal,
        store: request.store,
      });
    })
  );
