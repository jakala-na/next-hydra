import type { IdentityRoleAssignments } from "@repo/auth-contract/role-assignments";
import { withCommandOutput } from "@repo/cli-core/command-output";
import { ConfigProvider, Console, Effect, Layer } from "effect";
import { CliError, Command, Flag, Prompt } from "effect/cli";

import { CommercetoolsRestClient } from "../../client/rest-client";
import {
  CompanyIdentitySync,
  companyIdentitySyncLayer,
} from "../../company/identity-sync";
import {
  companyIdentitySyncSourceLayer,
  allIdentitySyncBusinessUnits,
  allIdentitySyncCustomers,
} from "../../company/identity-sync-source";
import { createCommerceCliLayer } from "../layer";

export const createCompanyIdentitiesCommand = <E, R, E2, R2>(
  provider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>,
  identities: Layer.Layer<IdentityRoleAssignments, E2, R2>
) =>
  Command.make("company-identities", {}, () => Effect.void).pipe(
    Command.withSubcommands([
      Command.make(
        "sync",
        { yes: Flag.Boolean("yes").pipe(Flag.withDefault(false)) },
        ({ yes }) =>
          withCommandOutput(
            {
              context: "company identities",
              failureNote:
                "Synchronization is resumable. Fix the reported configuration and rerun the command.",
              title: "Synchronize company role assignments",
            },
            () =>
              Effect.gen(function* () {
                if (
                  !yes &&
                  !(yield* Prompt.Confirm({
                    initial: false,
                    message:
                      "Synchronize existing commerce customers and company roles to identity metadata?",
                  }))
                ) {
                  return;
                }
                const { apiRoot } = yield* CommercetoolsRestClient;
                const sync = yield* CompanyIdentitySync;
                for (const unit of yield* allIdentitySyncBusinessUnits(
                  apiRoot
                )) {
                  yield* sync.syncBusinessUnit(unit.id);
                }
                for (const customer of yield* allIdentitySyncCustomers(
                  apiRoot
                )) {
                  yield* sync.syncCustomer(customer.id);
                }
                yield* Console.log(
                  "Company identity role assignments synchronized."
                );
              }).pipe(
                Effect.mapError(
                  () =>
                    new CliError.UserError({
                      cause: undefined,
                      userMessage:
                        "Company identity synchronization failed. Check commerce/Auth API access and metadata capacity, then retry.",
                    })
                )
              )
          )
      ).pipe(
        Command.provide(
          Layer.mergeAll(
            createCommerceCliLayer(provider),
            companyIdentitySyncLayer.pipe(
              Layer.provide(
                Layer.mergeAll(
                  identities.pipe(
                    Layer.provide(ConfigProvider.layer(provider))
                  ),
                  companyIdentitySyncSourceLayer.pipe(
                    Layer.provide(createCommerceCliLayer(provider))
                  )
                )
              )
            ),
            identities.pipe(Layer.provide(ConfigProvider.layer(provider)))
          )
        )
      ),
    ])
  );
