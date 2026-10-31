import { createHash } from "node:crypto";

import type { ByProjectKeyRequestBuilder } from "@commercetools/platform-sdk";
import type { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import {
  CompanyPurchasingPolicy,
  sameCompanyPurchasingPolicy,
} from "@repo/commerce-core/domain/company-purchasing-policy";
import type { Store } from "@repo/commerce-core/store";
import { Effect, Option, Schema } from "effect";

import type { CommercetoolsGraphQLClient } from "../client/graphql-client";
import { graphql } from "../graphql";

type GraphqlClient = CommercetoolsGraphQLClient["Service"];

export const COMPANY_PURCHASING_CONTAINER = "company-purchasing";
export const CompanyPurchasingAssignment = Schema.Struct({
  businessUnitId: Schema.NonEmptyString,
  distributionChannelId: Schema.NonEmptyString,
  distributionChannelKey: Schema.NonEmptyString,
  policy: CompanyPurchasingPolicy,
});
export type CompanyPurchasingAssignment =
  typeof CompanyPurchasingAssignment.Type;
export const companyPurchasingKey = (
  businessUnitId: string,
  storeKey: string
) =>
  createHash("sha256")
    .update(JSON.stringify([businessUnitId, storeKey]))
    .digest("hex");
const assignmentQuery = graphql(`
  query CompanyPurchasingAssignment($key: String!) {
    customObject(container: "company-purchasing", key: $key) {
      value
    }
  }
`);

/** Provider-owned company terms. Never changes the employee's own Customer Group. */
export const readCompanyPurchasing = (
  client: GraphqlClient,
  businessUnitId: CommerceBusinessUnitId,
  store: Pick<Store, "storeKey" | "currency">
) =>
  Effect.gen(function* () {
    const response = yield* Effect.tryPromise(
      async () =>
        await client.query(assignmentQuery, {
          key: companyPurchasingKey(businessUnitId, store.storeKey),
        })
    );
    if (response.error || !response.data) {
      return yield* Effect.fail(
        new Error("Company purchasing assignment could not be read.")
      );
    }
    const object = response.data.customObject;
    if (object === null) {
      return undefined;
    }
    const assignment = yield* Schema.decodeUnknownEffect(
      CompanyPurchasingAssignment
    )(object.value);
    if (
      assignment.businessUnitId !== businessUnitId ||
      assignment.policy.storeKey !== store.storeKey ||
      assignment.policy.currency !== store.currency
    ) {
      return yield* Effect.fail(
        new Error(
          "Company purchasing assignment does not match this company, Store and currency."
        )
      );
    }
    return assignment;
  });

export const saveCompanyPurchasing = (
  api: ByProjectKeyRequestBuilder,
  assignment: CompanyPurchasingAssignment
) =>
  Effect.gen(function* () {
    const key = companyPurchasingKey(
      assignment.businessUnitId,
      assignment.policy.storeKey
    );
    const current = yield* Effect.tryPromise(async () => {
      const response = await api
        .customObjects()
        .withContainerAndKey({ container: COMPANY_PURCHASING_CONTAINER, key })
        .get()
        .execute();
      return Schema.decodeUnknownSync(Schema.Struct({ value: Schema.Unknown }))(
        response.body
      );
    }).pipe(
      Effect.catchTag("UnknownError", (error) => {
        const status = Schema.decodeUnknownOption(
          Schema.Struct({ statusCode: Schema.Finite })
        )(error.cause);
        return Option.isSome(status) && status.value.statusCode === 404
          ? Effect.void
          : Effect.fail(error);
      })
    );
    if (current !== undefined) {
      const prior = yield* Schema.decodeUnknownEffect(
        CompanyPurchasingAssignment
      )(current.value);
      if (
        !sameCompanyPurchasingPolicy(prior.policy, assignment.policy) ||
        prior.businessUnitId !== assignment.businessUnitId ||
        prior.distributionChannelId !== assignment.distributionChannelId ||
        prior.distributionChannelKey !== assignment.distributionChannelKey
      ) {
        return yield* Effect.fail(
          new Error(
            "Company purchasing terms have already been assigned differently."
          )
        );
      }
      return;
    }
    yield* Effect.tryPromise(
      async () =>
        await api
          .customObjects()
          .post({
            body: {
              container: COMPANY_PURCHASING_CONTAINER,
              key,
              value: assignment,
              version: 0,
            },
          })
          .execute()
    );
  });
