import "server-only";
import type { ApprovedRegistration } from "@repo/company-registration/domain/registration";
import {
  Registration,
  registrationBlocksEmail,
} from "@repo/company-registration/domain/registration";
import { RegistrationInvitationIssueAttempt } from "@repo/company-registration/services/registration-invitation-issue-attempt";
import {
  RegistrationQueries,
  RegistrationQueryFailure,
  RegistrationNotFoundByInvitationId,
  listRegistrationRecords,
} from "@repo/company-registration/services/registration-queries";
import { VersionedKeyValueStore } from "@repo/versioned-store";
import { Effect, Layer, Schema } from "effect";

import { versionedKeyValueStoreLayer } from "../versioned-store";

export const registrationQueriesStorageLayer = Layer.effect(
  RegistrationQueries,
  Effect.gen(function* () {
    const store = yield* VersionedKeyValueStore;
    const read = store
      .values(Schema.Union([Registration, RegistrationInvitationIssueAttempt]))
      .pipe(
        Effect.map((records) =>
          records.map(({ value }) => value).filter(Schema.is(Registration))
        ),
        Effect.mapError(
          (error) =>
            new RegistrationQueryFailure({
              cause: error,
              message: "Shopify registration records could not be read",
              operation: "list",
              reason: error.reason,
            })
        )
      );
    return RegistrationQueries.of({
      findByInvitationId: (invitationId) =>
        read.pipe(
          Effect.flatMap((registrations) => {
            const found = registrations.find(
              (registration): registration is ApprovedRegistration =>
                registration._tag === "ApprovedRegistration" &&
                registration.invitationId === invitationId
            );
            return found
              ? Effect.succeed(found)
              : Effect.fail(
                  new RegistrationNotFoundByInvitationId({
                    invitationId,
                    message: "Registration invitation was not found",
                  })
                );
          })
        ),
      hasBlockingEmail: (email, authUserId) =>
        read.pipe(
          Effect.map((registrations) =>
            registrations.some((registration) =>
              registrationBlocksEmail(registration, email, authUserId)
            )
          )
        ),
      list: (input) =>
        read.pipe(
          Effect.flatMap((registrations) =>
            listRegistrationRecords(
              registrations.map((registration) => ({
                id: registration.id,
                registration,
                createdAt: registration.createdAt,
                lastModifiedAt: registration.updatedAt,
              })),
              input
            )
          )
        ),
    });
  })
);
export const registrationQueriesLayer = ({
  container,
}: {
  readonly container: string;
}) =>
  registrationQueriesStorageLayer.pipe(
    Layer.provide(versionedKeyValueStoreLayer({ container }))
  );
