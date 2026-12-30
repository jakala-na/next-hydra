import { expect, it } from "@effect/vitest";
import { NextRequestApi } from "@repo/actions/next-request";
import { NextServer } from "@repo/actions/next-server";
import { AuthSession, AuthSessionAdapter } from "@repo/auth-contract/session";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceBusinessUnitLabel,
  CommerceCustomerId,
  CommerceBusinessUnitMembership,
} from "@repo/commerce-core/domain/commerce-account";
import { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import { storefrontHeaders } from "@repo/commerce-core/store/fixture";
import { Effect, Layer } from "effect";

import { companyNavigationProgram, selectCompanyProgram } from "./programs";

it.effect(
  "verifies company access before writing a selection cookie or refreshing the page",
  () =>
    Effect.gen(function* () {
      const writes: string[] = [];
      let refreshes = 0;
      let selection: string | undefined;
      const layer = Layer.mergeAll(
        Layer.succeed(AuthSessionAdapter, {
          read: Effect.succeed(
            new AuthSession({
              permissions: { has: () => false },
              sessionId: "site-session",
              user: {
                email: "buyer@example.com",
                firstName: null,
                id: "site-user",
                lastName: null,
                profilePictureUrl: null,
              },
            })
          ),
        }),
        Layer.succeed(CommerceBuyerAccounts, {
          getCustomerIdByAuthUserId: () =>
            Effect.succeed(CommerceCustomerId.make("customer-1")),
          getCustomerProfile: () => Effect.die("Profile is unused"),
          listBusinessUnitMembershipsForCustomerInStore: () =>
            Effect.succeed([
              new CommerceBusinessUnitMembership({
                businessUnitId: CommerceBusinessUnitId.make("company-1"),
                businessUnitKey: CommerceBusinessUnitKey.make("company-1"),
                businessUnitLabel:
                  CommerceBusinessUnitLabel.make("Company One"),
                roles: ["buyer"],
              }),
            ]),
        }),
        Layer.succeed(NextRequestApi, {
          connect: () => Effect.void,
          getHeaders: () => Effect.succeed(storefrontHeaders("en-US")),
          getCookies: () =>
            Effect.succeed({
              delete: () => undefined,
              get: () =>
                selection === undefined ? undefined : { value: selection },
              set: (_name, value) => {
                writes.push(value);
                selection = value;
              },
            }),
          getLocale: () => Effect.succeed("en-US"),
        }),
        Layer.succeed(NextServer, {
          refresh: () =>
            Effect.sync(() => {
              refreshes += 1;
            }),
          revalidatePath: () => Effect.void,
        })
      );
      yield* selectCompanyProgram("foreign-company").pipe(
        Effect.provide(layer)
      );
      expect({ refreshes, writes }).toEqual({ refreshes: 0, writes: [] });
      selection = "revoked-company";
      const stale = yield* companyNavigationProgram("en-US").pipe(
        Effect.provide(layer)
      );
      expect(stale).toMatchObject({
        memberships: [expect.objectContaining({ businessUnitId: "company-1" })],
        selected: undefined,
      });
      expect(writes).toEqual([]);
      yield* selectCompanyProgram("company-1").pipe(Effect.provide(layer));
      expect({ refreshes, writes }).toEqual({
        refreshes: 1,
        writes: ["company-1"],
      });
      expect(
        yield* companyNavigationProgram("en-US").pipe(Effect.provide(layer))
      ).toMatchObject({ selected: "company-1" });
    })
);
