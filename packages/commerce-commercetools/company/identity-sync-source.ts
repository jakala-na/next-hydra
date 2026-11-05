import type {
  BusinessUnit,
  ByProjectKeyRequestBuilder,
  Customer,
} from "@commercetools/platform-sdk";
import { Array as EffectArray, Order, Effect, Layer, Schema } from "effect";

import { CommercetoolsRestClient } from "../client/rest-client";
import {
  CompanyIdentitySyncSource,
  identitySyncFailure,
} from "./identity-sync";
import type { CompanyIdentitySyncSourceValue } from "./identity-sync";

const container = "company-identity-sync";
const Checkpoint = Schema.Struct({
  ids: Schema.Array(Schema.NonEmptyString).check(Schema.isUnique()),
});
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Native SDK failures are decoded at the transport seam.
const missing = (cause: unknown) =>
  Schema.is(Schema.Struct({ statusCode: Schema.Literal(404) }))(cause);
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Only the safe HTTP status is extracted from native SDK failures.
const nativeFailure = (operation: string, cause: unknown) => {
  const status = Schema.decodeUnknownOption(
    Schema.Struct({ statusCode: Schema.Int })
  )(cause);
  return identitySyncFailure(
    operation,
    status._tag === "Some"
      ? `Company identity request failed with commercetools HTTP ${status.value.statusCode}.`
      : undefined
  );
};
const request = <A>(operation: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    catch: (cause) => nativeFailure(operation, cause),
    try: run,
  });
const optional = <A>(operation: string, run: () => Promise<A>) =>
  Effect.tryPromise({ catch: (cause) => ({ cause }), try: run }).pipe(
    Effect.catch((error) =>
      missing(error.cause)
        ? Effect.succeed(undefined)
        : Effect.fail(nativeFailure(operation, error.cause))
    )
  );

/** Cursor pagination avoids the Platform's offset ceiling. */
export const listIdentitySyncResources = <A extends { readonly id: string }>(
  read: (after: string | undefined) => Promise<readonly A[]>
) =>
  Effect.gen(function* () {
    const results: A[] = [];
    let after: string | undefined;
    for (;;) {
      const cursor = after;
      const page = yield* request(
        "company.identities.list",
        async () => await read(cursor)
      );
      results.push(...page);
      if (page.length < 100) {
        return results;
      }
      const last = page.at(-1)?.id;
      if (!last || (after && last <= after)) {
        return yield* identitySyncFailure("company.identities.cursor");
      }
      after = last;
    }
  });

const customerPredicate = (id: string) =>
  `associates(customer(id=${JSON.stringify(id)})) or inheritedAssociates(customer(id=${JSON.stringify(id)}))`;
const rolesFor = (unit: BusinessUnit, id: string) =>
  EffectArray.sort(
    [
      ...new Set([
        ...(unit.associates ?? [])
          .filter((associate) => associate.customer.id === id)
          .flatMap((associate) =>
            associate.associateRoleAssignments.map(
              ({ associateRole }) => associateRole.key
            )
          ),
        ...(unit.inheritedAssociates ?? [])
          .filter((associate) => associate.customer.id === id)
          .flatMap((associate) =>
            associate.associateRoleAssignments.map(
              ({ associateRole }) => associateRole.key
            )
          ),
      ]),
    ],
    Order.String
  );

export const makeCompanyIdentitySyncSource = (
  api: ByProjectKeyRequestBuilder
): CompanyIdentitySyncSourceValue => ({
  assignments: (authUserId) =>
    Effect.gen(function* () {
      const customers = yield* request(
        "company.identities.customerIdentity",
        async () =>
          await api
            .customers()
            .get({
              queryArgs: {
                limit: 2,
                where: `externalId=${JSON.stringify(authUserId)}`,
              },
            })
            .execute()
            .then(({ body }) => body.results)
      );
      if (customers.length > 1) {
        return yield* identitySyncFailure(
          "company.identities.ambiguousIdentity"
        );
      }
      const [customer] = customers;
      if (customer?.authenticationMode !== "ExternalAuth") {
        return {};
      }
      const units = yield* listIdentitySyncResources<BusinessUnit>(
        async (after) =>
          await api
            .businessUnits()
            .get({
              queryArgs: {
                limit: 100,
                sort: "id asc",
                where: [
                  `(${customerPredicate(customer.id)})`,
                  ...(after ? [`id>${JSON.stringify(after)}`] : []),
                ],
                withTotal: false,
              },
            })
            .execute()
            .then(({ body }) => body.results)
      );
      return Object.fromEntries(
        EffectArray.sort(
          units.filter((unit) => unit.status === "Active"),
          Order.mapInput(Order.String, (unit: BusinessUnit) => unit.id)
        ).map((unit) => [unit.id, rolesFor(unit, customer.id)])
      );
    }),
  businessUnit: (id) =>
    optional(
      "company.identities.unit",
      async () =>
        await api
          .businessUnits()
          .withId({ ID: id })
          .get()
          .execute()
          .then(({ body }) => body)
    ).pipe(
      Effect.map((unit) =>
        unit === undefined
          ? undefined
          : {
              customerIds: EffectArray.sort(
                [
                  ...new Set(
                    [
                      ...(unit.associates ?? []),
                      ...(unit.inheritedAssociates ?? []),
                    ].map(({ customer }) => customer.id)
                  ),
                ],
                Order.String
              ),
              revision: unit.version,
            }
      )
    ),
  checkpoint: (key) =>
    optional(
      "company.identities.checkpoint.read",
      async () =>
        await api
          .customObjects()
          .withContainerAndKey({ container, key })
          .get()
          .execute()
          .then(({ body }) => body)
    ).pipe(
      Effect.flatMap((object) =>
        object === undefined
          ? Effect.succeed({ ids: [], version: 0 })
          : Schema.decodeUnknownEffect(Checkpoint)(object.value).pipe(
              Effect.map(({ ids }) => ({ ids, version: object.version })),
              Effect.mapError(() =>
                identitySyncFailure("company.identities.checkpoint.decode")
              )
            )
      )
    ),
  customer: (id) =>
    optional(
      "company.identities.customer",
      async () =>
        await api
          .customers()
          .withId({ ID: id })
          .get()
          .execute()
          .then(({ body }) => body)
    ).pipe(
      Effect.map((customer) =>
        customer === undefined
          ? undefined
          : {
              authUserId:
                customer.authenticationMode === "ExternalAuth"
                  ? customer.externalId
                  : undefined,
            }
      )
    ),
  saveCheckpoint: (key, previous, ids) =>
    request("company.identities.checkpoint.write", async () => {
      const object = await api
        .customObjects()
        .post({
          body: {
            container,
            key,
            value: { ids: EffectArray.sort([...new Set(ids)], Order.String) },
            version: previous.version,
          },
        })
        .execute()
        .then(({ body }) => body);
      return {
        ids: EffectArray.sort([...new Set(ids)], Order.String),
        version: object.version,
      };
    }),
});

export const allIdentitySyncBusinessUnits = (api: ByProjectKeyRequestBuilder) =>
  listIdentitySyncResources<BusinessUnit>(
    async (after) =>
      await api
        .businessUnits()
        .get({
          queryArgs: {
            limit: 100,
            sort: "id asc",
            where: after ? [`id>${JSON.stringify(after)}`] : [],
            withTotal: false,
          },
        })
        .execute()
        .then(({ body }) => body.results)
  );
export const allIdentitySyncCustomers = (api: ByProjectKeyRequestBuilder) =>
  listIdentitySyncResources<Customer>(
    async (after) =>
      await api
        .customers()
        .get({
          queryArgs: {
            limit: 100,
            sort: "id asc",
            where: after ? [`id>${JSON.stringify(after)}`] : [],
            withTotal: false,
          },
        })
        .execute()
        .then(({ body }) => body.results)
  );

export const companyIdentitySyncSourceLayer = Layer.effect(
  CompanyIdentitySyncSource,
  Effect.gen(function* () {
    const { apiRoot } = yield* CommercetoolsRestClient;
    return makeCompanyIdentitySyncSource(apiRoot);
  })
);
