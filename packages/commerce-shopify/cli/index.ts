import { ConfigProvider, Console, Effect, Layer, Option } from "effect";
import type { Effect as EffectType } from "effect";
import { CliError, Command, Flag } from "effect/cli";

import { createCustomerAccountsCommand } from "./customer-accounts";
import { createDataCommand } from "./data";
import { ShopifyMarkets } from "./markets";

export { commerceSearchIndexingSource } from "./search-indexing";

/** The selected commerce provider contributes this command to the workspace CLI. */
export const createCommerceCommand = <E, R>(
  configProvider: EffectType.Effect<ConfigProvider.ConfigProvider, E, R>
) => {
  const provision = Command.make(
    "provision",
    {
      dryRun: Flag.Boolean("dry-run").pipe(
        Flag.withDescription(
          "Read current Markets and show changes without applying them"
        ),
        Flag.withDefault(false)
      ),
      stores: Flag.String("stores").pipe(
        Flag.optional,
        Flag.withDescription(
          "Comma-separated Store keys; provisions their declared Markets (defaults to all Stores)"
        )
      ),
    },
    ({ stores, dryRun }) =>
      Effect.gen(function* () {
        const markets = yield* ShopifyMarkets;
        const requested = stores.pipe(
          Option.map((value) => value.split(",").map((key) => key.trim()))
        );
        const changes = yield* markets.provision({
          dryRun,
          storeKeys: Option.getOrUndefined(requested),
        });
        yield* Console.log(
          dryRun
            ? "Shopify Markets plan (no changes applied)"
            : "Shopify Markets provisioned"
        );
        for (const change of changes) {
          yield* Console.log(
            `  ${change.action}: ${change.key} (${change.handle}), ${change.countries.join(", ")} → ${change.currency}`
          );
        }
        yield* Console.log(
          "Payment-provider activation, shipping rates and catalog import are separate setup steps."
        );
      }).pipe(
        Effect.mapError(
          (cause) =>
            new CliError.UserError({
              cause,
              userMessage: cause.message,
            })
        )
      )
  ).pipe(
    Command.provide(
      ShopifyMarkets.layer.pipe(
        Layer.provide(ConfigProvider.layer(configProvider))
      )
    )
  );

  return Command.make("commerce", {}, () => Effect.void).pipe(
    Command.withDescription("Shopify administration commands"),
    Command.withSubcommands([
      createDataCommand(configProvider),
      createCustomerAccountsCommand(configProvider),
      Command.make("project", {}, () => Effect.void).pipe(
        Command.withDescription("Configure an existing Shopify store"),
        Command.withSubcommands([provision])
      ),
    ])
  );
};
