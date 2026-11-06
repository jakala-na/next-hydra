import {
  AuthDataProvisioner,
  AuthDataProvisioningFailure,
  mergePermissionGrant,
} from "@repo/auth-contract/data-provisioning";
import type {
  AuthDataProvisionerValue,
  RecordAuthProvisioningWrite,
} from "@repo/auth-contract/data-provisioning";
import { IdentityMembershipProjectionFailure } from "@repo/auth-contract/identity-memberships";
import type { PermissionGrant } from "@repo/auth-contract/permissions";
import { IdentityRoleAssignments } from "@repo/auth-contract/role-assignments";
import { ProvisionedAuthUser } from "@repo/auth-contract/user-input";
import type { AuthUserInput } from "@repo/auth-contract/user-input";
import { WorkOS } from "@workos-inc/node";
import {
  Config,
  ConfigProvider,
  Effect,
  Layer,
  Redacted,
  Schema,
} from "effect";
import type { Effect as EffectType } from "effect";

import { identityRoleAssignmentsLayerWith } from "./identity-roles";

type Users = WorkOS["userManagement"];
interface WorkosProvisioningUser {
  readonly id: string;
  readonly externalId: string | null;
  readonly email: string;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly profilePictureUrl: string | null;
  readonly metadata: Record<string, string>;
}
export type WorkosProvisioningMetadata = WorkosProvisioningUser["metadata"];
export interface WorkosProvisioningUsers {
  readonly getUserByExternalId: (
    key: string
  ) => Promise<WorkosProvisioningUser>;
  readonly getUser: (id: string) => Promise<WorkosProvisioningUser>;
  readonly createUser: (
    input: Parameters<Users["createUser"]>[0]
  ) => Promise<WorkosProvisioningUser>;
  readonly updateUser: (
    input: Parameters<Users["updateUser"]>[0]
  ) => Promise<WorkosProvisioningUser>;
}
const fail = () =>
  new AuthDataProvisioningFailure({
    message:
      "WorkOS data provisioning failed. Check native user conflicts, metadata and API access before retrying.",
  });
const request = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ catch: fail, try: run });
export const makeWorkosDataProvisioner = (
  target: string,
  client: EffectType.Effect<
    WorkosProvisioningUsers,
    AuthDataProvisioningFailure
  >
): AuthDataProvisionerValue => ({
  setGrant: Effect.fn("WorkOS.provisionPermissionGrant")(function* (
    grant: PermissionGrant,
    recordWrite?: RecordAuthProvisioningWrite
  ) {
    if (grant.scope.type === "organization") {
      return yield* fail();
    }
    const users = yield* client;
    const user = yield* request(
      async () => await users.getUser(grant.authUserId)
    );
    if (user.id !== grant.authUserId) {
      return yield* fail();
    }
    const document = yield* mergePermissionGrant(
      user.metadata.application_permissions,
      grant
    );
    const encoded = yield* Schema.encodeUnknownEffect(
      Schema.fromJsonString(Schema.Json)
    )(document).pipe(Effect.mapError(fail));
    if (encoded.length > 600 || !/^[\u0020-\u007E]*$/u.test(encoded)) {
      return yield* new AuthDataProvisioningFailure({
        message:
          "WorkOS permission metadata must fit its 600-character ASCII value limit. Choose another permission authority for larger grant documents.",
      });
    }
    const saved = yield* request(
      async () =>
        await users.updateUser({
          metadata: { application_permissions: encoded },
          userId: user.id,
        })
    );
    yield* recordWrite?.("grant.update", user.id) ?? Effect.void;
    if (
      saved.id !== user.id ||
      saved.metadata.application_permissions !== encoded
    ) {
      return yield* fail();
    }
    return grant;
  }),
  setRoles: (assignment, recordWrite) =>
    client.pipe(
      Effect.flatMap((users) =>
        IdentityRoleAssignments.pipe(
          Effect.flatMap((roles) =>
            roles.set(
              assignment,
              recordWrite?.("roles.update", assignment.authUserId).pipe(
                Effect.mapError(
                  (cause) =>
                    new IdentityMembershipProjectionFailure({
                      cause,
                      message: cause.message,
                      operation: "project",
                      reason: "unavailable",
                    })
                )
              )
            )
          ),
          Effect.provide(identityRoleAssignmentsLayerWith(users))
        )
      ),
      Effect.mapError(fail)
    ),
  target,
  upsertUser: Effect.fn("WorkOS.provisionUser")(function* (
    input: AuthUserInput,
    recordWrite?: RecordAuthProvisioningWrite
  ) {
    if (input.key.length > 64) {
      return yield* new AuthDataProvisioningFailure({
        message: "WorkOS external user keys may contain at most 64 characters.",
      });
    }
    const users = yield* client;
    const prior = yield* Effect.tryPromise({
      catch: (cause) =>
        Schema.decodeUnknownOption(Schema.Struct({ status: Schema.Finite }))(
          cause
        ),
      try: async () => await users.getUserByExternalId(input.key),
    }).pipe(
      Effect.catch((error) =>
        error._tag === "Some" && error.value.status === 404
          ? Effect.void
          : Effect.fail(fail())
      )
    );
    if (
      prior &&
      (prior.externalId !== input.key ||
        prior.email.toLowerCase() !== input.email.toLowerCase())
    ) {
      return yield* fail();
    }
    let user: WorkosProvisioningUser;
    if (prior) {
      user = prior;
      if (
        (input.firstName !== undefined &&
          input.firstName !== prior.firstName) ||
        (input.lastName !== undefined && input.lastName !== prior.lastName)
      ) {
        user = yield* request(
          async () =>
            await users.updateUser({
              firstName: input.firstName,
              lastName: input.lastName,
              userId: prior.id,
            })
        );
        yield* recordWrite?.("user.update", user.id) ?? Effect.void;
      }
    } else {
      user = yield* request(
        async () =>
          await users.createUser({
            email: input.email,
            emailVerified: false,
            externalId: input.key,
            firstName: input.firstName,
            lastName: input.lastName,
          })
      );
      yield* recordWrite?.("user.create", user.id) ?? Effect.void;
    }
    if (user.externalId !== input.key) {
      return yield* fail();
    }
    return yield* Schema.decodeEffect(ProvisionedAuthUser)({
      email: user.email,
      firstName: user.firstName,
      id: user.id,
      key: input.key,
      lastName: user.lastName,
      profilePictureUrl: user.profilePictureUrl,
    }).pipe(Effect.mapError(fail));
  }),
});
export const authDataProvisionerLayer = Layer.succeed(AuthDataProvisioner, {
  prepare: (provider) =>
    Effect.gen(function* () {
      const target = yield* Config.String("WORKOS_CLIENT_ID").pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, provider)
      );
      const client = yield* Effect.cached(
        Config.Redacted("WORKOS_API_KEY").pipe(
          Effect.provideService(ConfigProvider.ConfigProvider, provider),
          Effect.map(
            (apiKey) =>
              new WorkOS({ apiKey: Redacted.value(apiKey), clientId: target })
                .userManagement
          ),
          Effect.mapError(fail)
        )
      );
      return makeWorkosDataProvisioner(`workos:${target}`, client);
    }).pipe(Effect.mapError(fail)),
});
