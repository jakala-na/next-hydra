import { authInputModels } from "@repo/auth-contract/provisioning/input-models";
import {
  makeJsonProvisionCommand,
  makeJsonSchemaCommand,
} from "@repo/cli-core/json-migration-command";
import { CustomerInput } from "@repo/commerce-core/domain/customer";
import { commerceInputModels } from "@repo/commerce-data/input-models";
import { makeSetupCommand } from "@repo/commerce-data/migrate";
import { localization } from "@repo/site-config";
import {
  Config,
  ConfigProvider,
  Effect,
  Console,
  Option,
  Schema,
  Layer,
} from "effect";
import type { Effect as EffectType } from "effect";
import { Command, Flag, CliError } from "effect/cli";
import { DestinationError } from "migrate-sdk";

import { createCommercetoolsApiRoot } from "../../client/rest-client-live";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- The provider CLI is the migration composition root.
import { makeCustomerDestination } from "../../provisioning/customers";
import { prepareB2CProfile } from "../../provisioning/profile";
import { prepareStorefront } from "../../provisioning/storefront";
import { createBootstrapProjectApi } from "../project-provisioning/administration-live";
import { BootstrapCommercetoolsConfig } from "../project-provisioning/bootstrap-config";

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
  const storefront = Command.make(
    "storefront",
    {
      sourceStore: Flag.String("source-store"),
      store: Flag.String("store"),
      pricePercent: Flag.Int("price-percent").pipe(
        Flag.withSchema(Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)))),
        Flag.optional,
        Flag.withDescription(
          "Fill missing base prices using this percentage of the source amount"
        )
      ),
      copyLocale: Flag.String("copy-locale").pipe(
        Flag.atLeast(0),
        Flag.withDescription(
          "Fill missing catalog translations with TARGET=SOURCE. Repeat per locale."
        )
      ),
      apply: Flag.Boolean("apply").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Apply changes. The default only reads the project."
        )
      ),
    },
    (flags) =>
      Effect.gen(function* () {
        const config = yield* BootstrapCommercetoolsConfig;
        const result = yield* prepareStorefront(
          createBootstrapProjectApi(config),
          localization.storefronts,
          { ...flags, pricePercent: Option.getOrUndefined(flags.pricePercent) }
        );
        yield* Console.log(JSON.stringify(result, null, 2));
      }).pipe(
        Effect.mapError(
          (cause) =>
            new CliError.UserError({ cause, userMessage: cause.message })
        )
      )
  ).pipe(
    Command.withDescription(
      "Plan or create a configured demo Store sharing an existing assortment and warehouse"
    ),
    Command.provide(
      BootstrapCommercetoolsConfig.layer.pipe(
        Layer.provide(ConfigProvider.layer(configProvider))
      )
    )
  );
  return Command.make("data", {}, () => Effect.void).pipe(
    Command.withSubcommands([
      storefront,
      makeJsonSchemaCommand({ ...commerceInputModels, ...authInputModels }),
      makeSetupCommand(configProvider, prepareB2CProfile),
      makeJsonProvisionCommand({
        id: "customers",
        key: (input: CustomerInput) => input.key,
        prepare,
        revision: "commercetools-customers-v1",
        schema: CustomerInput,
      }),
    ])
  );
};
