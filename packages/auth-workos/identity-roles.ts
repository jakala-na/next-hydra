import {
  IdentityRoleAssignments,
  makeIdentityRoleAssignments,
} from "@repo/auth-contract/role-assignments";
import { hasTransientTransportCode } from "@repo/errors/transport";
import {
  GenericServerException,
  NotFoundException,
  RateLimitExceededException,
  WorkOS,
} from "@workos-inc/node";
import { Config, Effect, Layer, Redacted, Schema } from "effect";

const REQUEST_TIMEOUT_STATUS_CODE = 408;
const SERVER_ERROR_STATUS_CODE = 500;
const isWorkosMembershipProjectionUnavailable = (cause: unknown) =>
  cause instanceof RateLimitExceededException ||
  hasTransientTransportCode(cause) ||
  (cause instanceof GenericServerException &&
    (cause.status === REQUEST_TIMEOUT_STATUS_CODE ||
      cause.status >= SERVER_ERROR_STATUS_CODE));

export const makeWorkosIdentityRoleAssignments = (users: {
  readonly getUser: (id: string) => Promise<{
    readonly id: string;
    readonly metadata: Readonly<Record<string, string>>;
  }>;
  readonly updateUser: (
    input: Parameters<WorkOS["userManagement"]["updateUser"]>[0]
  ) => Promise<{ readonly id: string }>;
}) =>
  makeIdentityRoleAssignments({
    isNotFound: (cause) => cause instanceof NotFoundException,
    isRecoverableFailure: isWorkosMembershipProjectionUnavailable,
    read: async (userId) => {
      const user = await users.getUser(userId);
      return { id: user.id, roles: user.metadata.application_roles };
    },
    write: async (userId, roles) => {
      const encoded = JSON.stringify(roles).replaceAll(
        /[^\u0020-\u007E]/gu,
        (character) => {
          const code = character.codePointAt(0) ?? 0;
          if (code <= 0xff_ff) {
            return `\\u${code.toString(16).padStart(4, "0")}`;
          }
          const point = code - 0x1_00_00;
          return `\\u${(Math.floor(point / 0x4_00) + 0xd8_00).toString(16)}\\u${((point % 0x4_00) + 0xdc_00).toString(16)}`;
        }
      );
      if (encoded.length > 600) {
        throw new Error(
          "Role assignments exceed WorkOS metadata capacity; use a backend role source."
        );
      }
      await users.updateUser({
        metadata: { application_roles: encoded },
        userId,
      });
    },
  });
export const identityRoleAssignmentsLayerWith = (
  users: Parameters<typeof makeWorkosIdentityRoleAssignments>[0]
) =>
  Layer.succeed(
    IdentityRoleAssignments,
    makeWorkosIdentityRoleAssignments(users)
  );

export const identityRoleAssignmentsLayer = Layer.effect(
  IdentityRoleAssignments,
  Effect.gen(function* () {
    const apiKey = yield* Config.schema(
      Schema.RedactedFromValue(Schema.NonEmptyString),
      "WORKOS_API_KEY"
    );
    return makeWorkosIdentityRoleAssignments(
      new WorkOS({ apiKey: Redacted.value(apiKey) }).userManagement
    );
  })
);
