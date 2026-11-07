import { authInputModels } from "@repo/auth-contract/provisioning/input-models";
import {
  makeJsonProvisionCommand,
  makeJsonSchemaCommand,
} from "@repo/cli-core/json-migration-command";
import { CustomerInput } from "@repo/commerce-core/domain/customer";
import { makeContentReferencesCommand } from "@repo/commerce-core/provisioning/content-references";
import { commerceInputModels } from "@repo/commerce-core/provisioning/input-models";
import { makeSetupCommand } from "@repo/commerce-core/provisioning/pipeline";
import { Config, ConfigProvider, Effect } from "effect";
import type { Effect as EffectType } from "effect";
import { Command } from "effect/cli";
import { DestinationError } from "migrate-sdk";

import { createCommercetoolsApiRoot } from "../../client/rest-client-live";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- The provider CLI is the migration composition root.
import { makeCustomerDestination } from "../../provisioning/customers";
import { prepareB2CProfile } from "../../provisioning/profile";

export const createDataCommand = <E, R>(
  configProvider: EffectType.Effect<ConfigProvider.ConfigProvider, E, R>
) => {
  const prepare = Effect.gen(function* () {
    const provider = yield* configProvider;
    const target = yield* Config.all({
      projectKey: Config.String("COMMERCETOOLS_PROJECT_KEY"),
      region: Config.String("COMMERCETOOLS_REGION"),
    }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, provider));
    const client = yield* Effect.cached(
      Config.all({
        clientId: Config.String("COMMERCETOOLS_CLIENT_ID"),
        clientSecret: Config.Redacted("COMMERCETOOLS_CLIENT_SECRET"),
        scope: Config.String("COMMERCETOOLS_SCOPE"),
      }).pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, provider),
        Effect.map((configuration) =>
          createCommercetoolsApiRoot(
            { ...configuration, ...target },
            { enableRetry: false }
          ).withProjectKey({ projectKey: target.projectKey })
        ),
        Effect.mapError(
          () =>
            new DestinationError({
              message:
                "Configure Commercetools customer provisioning credentials.",
            })
        )
      )
    );
    return {
      destination: makeCustomerDestination(client),
      target: `${target.region}/${target.projectKey}`,
    };
  });
  return Command.make("data", {}, () => Effect.void).pipe(
    Command.withSubcommands([
      makeContentReferencesCommand((keys) =>
        Effect.gen(function* () {
          const provider = yield* configProvider;
          const config = yield* Config.all({
            projectKey: Config.String("COMMERCETOOLS_PROJECT_KEY"),
            region: Config.String("COMMERCETOOLS_REGION"),
            clientId: Config.String("COMMERCETOOLS_CLIENT_ID"),
            clientSecret: Config.Redacted("COMMERCETOOLS_CLIENT_SECRET"),
            scope: Config.String("COMMERCETOOLS_SCOPE"),
          }).pipe(
            Effect.provideService(ConfigProvider.ConfigProvider, provider)
          );
          const api = createCommercetoolsApiRoot(config, {
            enableRetry: false,
          }).withProjectKey({ projectKey: config.projectKey });
          const rows = yield* Effect.forEach(keys, (key) =>
            Effect.tryPromise({
              try: async () => {
                const result = await api
                  .categories()
                  .get({
                    queryArgs: {
                      where: "key = " + JSON.stringify(key),
                      limit: 2,
                    },
                  })
                  .execute();
                if (result.body.results.length !== 1)
                  throw new Error(
                    "Missing or ambiguous imported category: " + key
                  );
                return [key, result.body.results[0]!.id] as const;
              },
              catch: (cause) =>
                new DestinationError({
                  message:
                    cause instanceof Error
                      ? cause.message
                      : "Could not read imported categories.",
                }),
            })
          );
          return Object.fromEntries(rows);
        })
      ),
      makeJsonSchemaCommand({ ...commerceInputModels, ...authInputModels }),
      makeSetupCommand(configProvider, prepareB2CProfile),
      makeJsonProvisionCommand({
        id: "customers",
        key: (input: typeof CustomerInput.Type) => input.key,
        prepare,
        revision: "commercetools-customers-v1",
        schema: CustomerInput,
      }),
    ])
  );
};
