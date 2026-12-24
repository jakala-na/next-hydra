import { Effect, Schema } from "effect";

import type { CommercetoolsWebhookEvent } from "../webhooks/event";
import { EventConsumerFailure } from "../webhooks/receiver";
import type { CommerceEventConsumer } from "../webhooks/receiver";
import { companyIdentitySubscription } from "./identity-subscription";

export type CompanyIdentityChange =
  | {
      readonly kind: "customer";
      readonly id: string;
      readonly previousAuthUserId?: string;
    }
  | {
      readonly kind: "business-unit";
      readonly id: string;
      readonly removedCustomerIds: readonly string[];
    };

const RemovedAssociate = Schema.Struct({
  associate: Schema.Struct({
    customer: Schema.Struct({ id: Schema.NonEmptyString }),
  }),
});
const DeletedCustomer = Schema.Struct({
  resourceUserProvidedIdentifiers: Schema.optional(
    Schema.Struct({ externalId: Schema.optional(Schema.NonEmptyString) })
  ),
});

const changeFromEvent = Effect.fn("CompanyIdentityChange.fromEvent")(function* (
  event: CommercetoolsWebhookEvent
) {
  if (event.resourceTypeId === "customer") {
    const identifiers = Schema.decodeUnknownOption(DeletedCustomer)(event.data);
    return {
      id: event.resourceId,
      kind: "customer",
      previousAuthUserId:
        event.notificationType === "ResourceDeleted" &&
        identifiers._tag === "Some"
          ? identifiers.value.resourceUserProvidedIdentifiers?.externalId
          : undefined,
    } satisfies CompanyIdentityChange;
  }
  let removedCustomerIds: readonly string[] = [];
  if (event.notificationType === "Message") {
    const associate = Schema.decodeUnknownOption(RemovedAssociate)(event.data);
    if (associate._tag === "Some") {
      removedCustomerIds = [associate.value.associate.customer.id];
    } else if (
      !Schema.is(
        Schema.Struct({
          payloadNotIncluded: Schema.Struct({
            payloadType: Schema.Literal("BusinessUnitAssociateRemoved"),
          }),
        })
      )(event.data)
    ) {
      return yield* new EventConsumerFailure({
        consumer: "company-identities",
        message: "Associate removal event is missing the Customer reference.",
        operation: "company.identities.removedAssociate",
        reason: "invalidEvent",
        status: 503,
      });
    }
    // Truncated native Messages use the seeded previous-roster checkpoint.
  }
  return {
    id: event.resourceId,
    kind: "business-unit",
    removedCustomerIds,
  } satisfies CompanyIdentityChange;
});

export const makeCompanyIdentityEventConsumer = (
  startSync: (change: CompanyIdentityChange) => Promise<void>
): CommerceEventConsumer => ({
  handle: (event) =>
    changeFromEvent(event).pipe(
      Effect.flatMap((change) =>
        Effect.tryPromise({
          catch: () =>
            new EventConsumerFailure({
              consumer: "company-identities",
              message: "Company identity workflow could not be started",
              operation: "company.identities.start",
              reason: "transport",
              status: 503,
            }),
          try: async () => {
            await startSync(change);
          },
        })
      )
    ),
  subscription: companyIdentitySubscription,
});
