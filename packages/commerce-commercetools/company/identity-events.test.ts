import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { vi } from "vitest";

import type { CommercetoolsWebhookEvent } from "../webhooks/event";
import { makeCompanyIdentityEventConsumer } from "./identity-events";
import type { CompanyIdentityChange } from "./identity-events";

const event = (
  data: CommercetoolsWebhookEvent["data"]
): CommercetoolsWebhookEvent => ({
  data,
  messageType: "BusinessUnitAssociateRemoved",
  notificationType: "Message",
  projectKey: "fixtures",
  resourceId: "unit-a",
  resourceTypeId: "business-unit",
  timestamp: "2026-11-04T10:00:00Z",
});

describe("Company identity event consumer", () => {
  it.effect(
    "submits removed members for reconciliation and supports truncated native messages",
    () =>
      Effect.gen(function* () {
        const startSync = vi
          .fn<(change: CompanyIdentityChange) => Promise<void>>()
          .mockResolvedValue(undefined);
        const consumer = makeCompanyIdentityEventConsumer(startSync);
        yield* consumer.handle(
          event({ associate: { customer: { id: "customer-a" } } })
        );
        yield* consumer.handle(
          event({
            payloadNotIncluded: {
              payloadType: "BusinessUnitAssociateRemoved",
            },
          })
        );
        expect(startSync.mock.calls).toEqual([
          [
            {
              id: "unit-a",
              kind: "business-unit",
              removedCustomerIds: ["customer-a"],
            },
          ],
          [{ id: "unit-a", kind: "business-unit", removedCustomerIds: [] }],
        ]);
      })
  );
  it.effect(
    "uses native deletion identifiers when the customer resource is already gone",
    () =>
      Effect.gen(function* () {
        const startSync = vi
          .fn<(change: CompanyIdentityChange) => Promise<void>>()
          .mockResolvedValue(undefined);
        const consumer = makeCompanyIdentityEventConsumer(startSync);
        yield* consumer.handle({
          ...event({
            resourceUserProvidedIdentifiers: { externalId: "user-a" },
          }),
          notificationType: "ResourceDeleted",
          resourceId: "customer-a",
          resourceTypeId: "customer",
        });
        expect(startSync).toHaveBeenCalledExactlyOnceWith({
          id: "customer-a",
          kind: "customer",
          previousAuthUserId: "user-a",
        });
      })
  );
  it.effect("fails the delivery when workflow submission fails", () =>
    Effect.gen(function* () {
      const startSync = vi
        .fn<(change: CompanyIdentityChange) => Promise<void>>()
        .mockRejectedValue(new Error("Workflow unavailable"));
      const consumer = makeCompanyIdentityEventConsumer(startSync);
      const failure = yield* consumer
        .handle(event({ associate: { customer: { id: "customer-a" } } }))
        .pipe(Effect.flip);
      expect(failure.status).toBe(503);
    })
  );
});
