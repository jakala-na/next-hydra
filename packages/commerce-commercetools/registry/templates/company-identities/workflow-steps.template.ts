/*{% echo imports %}*/
import { identityRoleAssignmentsLayer } from "@repo/auth/identity-roles";
import { Effect, Layer, Schema } from "effect";
import { FatalError, RetryableError } from "workflow";

import { commercetoolsRestClientLayer } from "../client/layers";
import type { CompanyIdentityChange } from "./identity-events";
import {
  CompanyIdentitySync,
  CompanyIdentitySyncFailure,
  companyIdentitySyncLayer,
} from "./identity-sync";
import { companyIdentitySyncSourceLayer } from "./identity-sync-source";

const services = companyIdentitySyncLayer.pipe(
  Layer.provide(
    Layer.mergeAll(
      identityRoleAssignmentsLayer,
      companyIdentitySyncSourceLayer.pipe(
        Layer.provide(commercetoolsRestClientLayer)
      )
    )
  )
);

export async function syncCompanyIdentity(change: CompanyIdentityChange) {
  "use step";
  await Effect.runPromise(
    Effect.gen(function* () {
      const sync = yield* CompanyIdentitySync;
      const reconciliation =
        change.kind === "customer"
          ? sync.syncCustomer(change.id, change.previousAuthUserId)
          : sync.syncBusinessUnit(change.id, change.removedCustomerIds);
      yield* reconciliation;
    }).pipe(
      Effect.provide(services),
      Effect.mapError((error) =>
        Schema.is(CompanyIdentitySyncFailure)(error)
          ? new RetryableError(`${error.operation}: ${error.message}`, {
              retryAfter: "30s",
            })
          : new FatalError(
              "Configure the customer Auth API and commerce runtime credentials in the API app."
            )
      )
    )
  );
}
