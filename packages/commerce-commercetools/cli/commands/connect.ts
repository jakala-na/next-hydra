/* oxlint-disable anti-slop-effect/no-service-constructor-imports -- The provider CLI composes its Connect administration layer. */
import { withCommandOutput } from "@repo/cli-core/command-output";
import { privateDotEnvFileLayer } from "@repo/cli-core/private-dotenv";
import { ConfigProvider, Console, Effect, Layer } from "effect";
import { CliError, Command, Flag, Prompt } from "effect/cli";

import {
  connectAdministrationLayer,
  connectHttpClientLayer,
} from "../connect/client";
import { deployConnectProxy } from "../connect/deploy";
import { BootstrapCommercetoolsConfig } from "../project-provisioning/bootstrap-config";

export const createConnectCommand = <E, R>(
  provider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>
) => {
  const bootstrap = BootstrapCommercetoolsConfig.layer.pipe(
    Layer.provide(ConfigProvider.layer(provider))
  );
  const administration = connectAdministrationLayer.pipe(
    Layer.provide(connectHttpClientLayer()),
    Layer.provideMerge(bootstrap)
  );
  const deploy = Command.make(
    "deploy",
    {
      connectorKey: Flag.String("connector-key").pipe(
        Flag.withDescription("Published Connect Proxy connector key")
      ),
      connectorVersion: Flag.Int("connector-version").pipe(
        Flag.withDescription(
          "Exact published Connector version; never upgrades implicitly"
        )
      ),
      deploymentKey: Flag.String("deployment-key").pipe(
        Flag.withDescription("Unique deployment key and Subscription suffix")
      ),
      dryRun: Flag.Boolean("dry-run").pipe(Flag.withDefault(false)),
      endpoint: Flag.String("endpoint").pipe(
        Flag.withDescription(
          "Full public HTTPS API receiver URL, including its path"
        )
      ),
      output: Flag.String("output").pipe(
        Flag.withDescription(
          "Private env output containing reusable proxy credentials and the runtime signing secret"
        ),
        Flag.withDefault(".env.connect.local")
      ),
      redeploy: Flag.Boolean("redeploy").pipe(
        Flag.withDescription(
          "Explicitly reconfigure or retry the same pinned deployment"
        ),
        Flag.withDefault(false)
      ),
      timeoutSeconds: Flag.Int("timeout").pipe(
        Flag.withDescription("Maximum deployment wait in seconds"),
        Flag.withDefault(900)
      ),
      type: Flag.Literals("type", ["sandbox", "production"]).pipe(
        Flag.withDefault("sandbox")
      ),
      yes: Flag.Boolean("yes").pipe(Flag.withDefault(false)),
    },
    ({
      connectorKey,
      connectorVersion,
      deploymentKey,
      dryRun,
      endpoint,
      redeploy,
      timeoutSeconds,
      type,
      output,
      yes,
    }) =>
      withCommandOutput(
        {
          context: "commercetools Connect",
          failureNote:
            "A deployment may still be running. Preserve the --output env file and inspect Connect before retrying.",
          title: "Deploy commerce event proxy",
        },
        () =>
          Effect.gen(function* () {
            if (!dryRun && !yes) {
              const confirmed = yield* Prompt.Confirm({
                initial: false,
                message: `Deploy ${connectorKey} version ${connectorVersion} as ${deploymentKey} and save its provisioning output?`,
              });
              if (!confirmed) {
                return yield* new CliError.UserError({
                  cause: undefined,
                  userMessage: "Connect deployment cancelled.",
                });
              }
            }
            const environment = yield* provider;
            const receipt = yield* deployConnectProxy(
              {
                connectorKey,
                connectorVersion,
                deploymentKey,
                dryRun,
                endpoint,
                output,
                redeploy,
                timeoutSeconds,
                type,
              },
              environment
            ).pipe(
              Effect.mapError(
                (error) =>
                  new CliError.UserError({
                    cause: undefined,
                    userMessage: error.message,
                  })
              )
            );
            yield* Console.log(
              `${receipt.action}: ${receipt.deploymentKey} (${receipt.status})`
            );
            yield* Console.log(`Receiver: ${receipt.endpoint}`);
            if (receipt.subscriptionVerified) {
              yield* Console.log(
                "Native Subscription verified. Copy only COMMERCETOOLS_WEBHOOK_SECRET from the output into the API runtime; keep CONNECT_PROXY_* credentials in provisioning."
              );
            }
          })
      )
  ).pipe(
    Command.withDescription(
      "Deploy a pinned, published Connect Proxy for the installed commerce event consumers"
    ),
    Command.provide(Layer.mergeAll(administration, privateDotEnvFileLayer))
  );
  return Command.make("connect", {}, () => Effect.void).pipe(
    Command.withDescription("Commercetools Connect deployment commands"),
    Command.withSubcommands([deploy])
  );
};
