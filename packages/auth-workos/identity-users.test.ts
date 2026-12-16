import { AuthUserId, Email } from "@repo/company-registration/domain/identity";
import {
  IdentityUserLookupFailure,
  IdentityUserNotFound,
  IdentityUsers,
} from "@repo/company-registration/services/identity-users";
import {
  NotFoundException,
  RateLimitExceededException,
  UnauthorizedException,
} from "@workos-inc/node";
import { Effect, Exit, Layer, Option, Redacted } from "effect";
import { describe, expect, it } from "vitest";

import { makeWorkosIdentityUsers } from "./identity-users";
import type { WorkosIdentityUserManagement } from "./identity-users";

const email = Redacted.make(Email.make("ada@example.com"), { label: "email" });

const makeUserManagement = (
  overrides: Partial<WorkosIdentityUserManagement> = {}
): WorkosIdentityUserManagement => ({
  getUser: async () =>
    await Promise.resolve({
      email: "ada@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
    }),
  listUsers: async () => await Promise.resolve({ data: [] }),
  ...overrides,
});

const makeLayer = (userManagement: WorkosIdentityUserManagement) =>
  Layer.succeed(IdentityUsers, makeWorkosIdentityUsers(userManagement));

describe(makeWorkosIdentityUsers, () => {
  it("checks WorkOS users by email with a one-record query", async () => {
    let listInput:
      | Parameters<WorkosIdentityUserManagement["listUsers"]>[0]
      | undefined;
    const layer = makeLayer(
      makeUserManagement({
        listUsers: async (input) => {
          listInput = input;
          return await Promise.resolve({
            data: [
              {
                email: "ada@example.com",
                firstName: null,
                id: "user-1",
                lastName: null,
              },
            ],
          });
        },
      })
    );

    await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        const exists = yield* identityUsers.hasUserWithEmail(email);
        const profile = yield* identityUsers.findByEmail(email);

        expect(exists).toBeTruthy();
        expect(Option.getOrUndefined(profile)).toMatchObject({
          authUserId: "user-1",
          name: "ada@example.com",
        });
        expect(listInput).toStrictEqual({
          email: "ada@example.com",
          limit: 1,
        });
      }).pipe(Effect.provide(layer))
    );
  });

  it("reads WorkOS user lists exposed through prototype getters", async () => {
    const response = new (class {
      readonly #data = [
        {
          email: "ada@example.com",
          firstName: null,
          id: "user-1",
          lastName: null,
        },
      ];

      get data() {
        return this.#data;
      }
    })();
    const layer = makeLayer(
      makeUserManagement({
        listUsers: async () => {
          await Promise.resolve();
          return response;
        },
      })
    );

    const exists = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers.hasUserWithEmail(email);
      }).pipe(Effect.provide(layer))
    );

    expect(exists).toBeTruthy();
  });

  it("resolves a schema-backed identity profile by auth user id", async () => {
    let requestedAuthUserId: string | undefined;
    const layer = makeLayer(
      makeUserManagement({
        getUser: async (authUserId) => {
          requestedAuthUserId = authUserId;
          return await Promise.resolve({
            email: "reviewer@example.com",
            firstName: "Grace",
            lastName: "Hopper",
          });
        },
      })
    );

    const profile = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers.getById(AuthUserId.make("user-1"));
      }).pipe(Effect.provide(layer))
    );

    expect(requestedAuthUserId).toBe("user-1");
    if (profile.firstName === undefined || profile.lastName === undefined) {
      throw new Error("Expected WorkOS profile names");
    }
    expect({
      authUserId: profile.authUserId,
      email: Redacted.value(profile.email),
      firstName: Redacted.value(profile.firstName),
      lastName: Redacted.value(profile.lastName),
      name: profile.name,
    }).toStrictEqual({
      authUserId: "user-1",
      email: "reviewer@example.com",
      firstName: "Grace",
      lastName: "Hopper",
      name: "Grace Hopper",
    });
  });

  it("maps coded WorkOS transport failures to unavailable identity lookups", async () => {
    const layer = makeLayer(
      makeUserManagement({
        getUser: async () =>
          await Promise.reject(
            new TypeError("fetch failed", {
              cause: Object.assign(new Error("socket reset"), {
                code: "ECONNRESET",
              }),
            })
          ),
      })
    );

    const failure = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers
          .getById(AuthUserId.make("user-1"))
          .pipe(Effect.flip);
      }).pipe(Effect.provide(layer))
    );

    expect(failure).toBeInstanceOf(IdentityUserLookupFailure);
    expect(failure).toMatchObject({
      operation: "getById",
      reason: "unavailable",
    });
  });

  it("does not infer provider availability from TypeError alone", async () => {
    const layer = makeLayer(
      makeUserManagement({
        getUser: async () =>
          await Promise.reject(new TypeError("application bug")),
      })
    );

    const failure = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers
          .getById(AuthUserId.make("user-1"))
          .pipe(Effect.flip);
      }).pipe(Effect.provide(layer))
    );

    expect(failure).toMatchObject({
      operation: "getById",
      reason: "unexpectedResponse",
    });
  });

  it("classifies WorkOS rate limits as recoverable", async () => {
    const layer = makeLayer(
      makeUserManagement({
        listUsers: async () =>
          await Promise.reject(
            new RateLimitExceededException("Too many requests", "request-1", 10)
          ),
      })
    );

    const failure = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers.hasUserWithEmail(email).pipe(Effect.flip);
      }).pipe(Effect.provide(layer))
    );

    expect(failure).toMatchObject({
      operation: "findByEmail",
      reason: "unavailable",
    });
  });

  it("treats malformed WorkOS user lists as defects", async () => {
    const layer = makeLayer(
      makeUserManagement({
        listUsers: async () =>
          await Promise.resolve({
            data: [
              {
                email: "ada@example.com",
                firstName: null,
                id: "",
                lastName: null,
              },
            ],
          }),
      })
    );

    const exit = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers.hasUserWithEmail(email).pipe(Effect.exit);
      }).pipe(Effect.provide(layer))
    );

    expect(Exit.hasDies(exit)).toBeTruthy();
  });

  it("maps a missing WorkOS profile to identity user not found", async () => {
    const layer = makeLayer(
      makeUserManagement({
        getUser: async () =>
          await Promise.reject(
            new NotFoundException({
              path: "/user_management/users/user-1",
              requestID: "request-1",
            })
          ),
      })
    );

    const failure = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers
          .getById(AuthUserId.make("user-1"))
          .pipe(Effect.flip);
      }).pipe(Effect.provide(layer))
    );

    expect(failure).toBeInstanceOf(IdentityUserNotFound);
    expect(failure).toMatchObject({ authUserId: "user-1" });
  });

  it("rejects malformed WorkOS profiles at the schema boundary", async () => {
    const layer = makeLayer(
      makeUserManagement({
        getUser: async () =>
          await Promise.resolve({ firstName: "Missing email" }),
      })
    );

    const exit = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers
          .getById(AuthUserId.make("user-1"))
          .pipe(Effect.exit);
      }).pipe(Effect.provide(layer))
    );

    expect(Exit.hasDies(exit)).toBeTruthy();
  });

  it("classifies WorkOS authentication failures as unexpected", async () => {
    const layer = makeLayer(
      makeUserManagement({
        listUsers: async () =>
          await Promise.reject(new UnauthorizedException("request-1")),
      })
    );

    const failure = await Effect.runPromise(
      Effect.gen(function* () {
        const identityUsers = yield* IdentityUsers;
        return yield* identityUsers.hasUserWithEmail(email).pipe(Effect.flip);
      }).pipe(Effect.provide(layer))
    );

    expect(failure).toBeInstanceOf(IdentityUserLookupFailure);
    expect(failure).toMatchObject({
      operation: "findByEmail",
      reason: "unexpectedResponse",
    });
  });
});
