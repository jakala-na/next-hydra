import {
  phase,
  renderReport,
  withCommandOutput,
} from "@repo/cli-core/command-output";
import { runtimeEnvironmentReceiptDescription } from "@repo/cli-core/runtime-environment";
import type { RuntimeEnvironmentPublisher } from "@repo/cli-core/runtime-environment";
import {
  runtimeEnvironmentDestinationFlags,
  runtimeEnvironmentDestinationFromFlags,
} from "@repo/cli-core/runtime-environment-cli";
import type {
  ContentIndexingOperation,
  ContentReindexOptions,
} from "@repo/search/content-indexing";
import type { ContentSearchProjection } from "@repo/search/content-search-projection";
import { localization } from "@repo/site-config";
import type { ConfigProvider, Layer, Effect as EffectType } from "effect";
import { Cause, Console, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

import { contentIndexName } from "../index-graph";
import type { ProductIndexScope, StoreConfiguration } from "../index-graph";
import type {
  ContentIndexingHandoff,
  ContentIndexingHandoffContext,
} from "./content-indexing-handoff";
import type { ContentSearchAppHook } from "./content-search-app-hook";
import {
  contentSearchAppConfigProvider,
  requireContentSearchAppHook,
} from "./content-search-app-hook";
import { searchCliError } from "./error-message";
import { createSearchProvisioningLayer } from "./layer";
import { searchOutput, searchProvisioningReport } from "./output";
import type { AlgoliaAdministration } from "./provisioning/administration";
import type { AlgoliaProvisioningConfig } from "./provisioning/config";
import { createAlgoliaProvisioningPlan } from "./provisioning/plan";
import type { ProvisionAlgoliaOptions } from "./provisioning/provision";
import { provisionAlgolia } from "./provisioning/provision";

export interface SearchCliComposition<CommerceError, ContentError> {
  readonly products?: {
    readonly storefronts: StoreConfiguration;
    readonly indexScope?: ProductIndexScope;
    readonly prepare: (
      provider: EffectType.Effect<ConfigProvider.ConfigProvider>
    ) => EffectType.Effect<
      NonNullable<ProvisionAlgoliaOptions["products"]>,
      CommerceError
    >;
    readonly generateTypes?: () => EffectType.Effect<void, CommerceError>;
  };
  readonly content: {
    readonly reindex?: (
      options: ContentReindexOptions,
      provider: ConfigProvider.ConfigProvider
    ) => EffectType.Effect<string, ContentError>;
    readonly indexingOperations: readonly ContentIndexingOperation[];
    readonly createIndexingHandoff: (
      indexName: string,
      context: ContentIndexingHandoffContext
    ) => ContentIndexingHandoff;
    readonly createProjection: (
      indexName: string,
      configProvider: EffectType.Effect<ConfigProvider.ConfigProvider>
    ) => EffectType.Effect<ContentSearchProjection, ContentError>;
    /**
     * Installs the CMS provider's content search app. Providers without a
     * search app (Drupal) omit the hook; the CLI then reports their manual
     * indexing handoff instead.
     */
    readonly installContentSearchApp?: ContentSearchAppHook<ContentError>;
  };
}

const asUserError = <A, E, R>(effect: EffectType.Effect<A, E, R>) =>
  effect.pipe(
    Effect.catchCause(
      (cause): EffectType.Effect<never, ReturnType<typeof searchCliError>> =>
        Cause.hasInterrupts(cause)
          ? Effect.failCause(cause.pipe(Cause.map(() => searchCliError(cause))))
          : Effect.fail(searchCliError(cause))
    )
  );

type SearchProvisioningLayer = Layer.Layer<
  | AlgoliaAdministration
  | AlgoliaProvisioningConfig
  | RuntimeEnvironmentPublisher,
  Layer.Error<ReturnType<typeof createSearchProvisioningLayer<never, never>>>,
  Layer.Services<ReturnType<typeof createSearchProvisioningLayer<never, never>>>
>;

export const createSearchCommand = <E, R, CommerceError, ContentError>(
  configProvider: EffectType.Effect<ConfigProvider.ConfigProvider, E, R>,
  composition: SearchCliComposition<CommerceError, ContentError>,
  provisioningLayer: (
    provider: EffectType.Effect<ConfigProvider.ConfigProvider>
  ) => SearchProvisioningLayer = createSearchProvisioningLayer
) => {
  const appSetup = composition.content.reindex
    ? "Built into web. Configure the CMS webhook and run search reindex."
    : "Manual setup";
  const provision = Command.make(
    "provision",
    {
      dryRun: Flag.Boolean("dry-run").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Print the selected locale search resources without changing Algolia"
        )
      ),
      indexPrefix: Flag.String("index-prefix").pipe(
        Flag.withDescription(
          "Optional namespace prepended to every managed Algolia index"
        ),
        Flag.optional
      ),
      installContentSearchApp: Flag.Boolean("install-content-search-app").pipe(
        Flag.withDefault(false),
        Flag.withDescription(
          "Install and configure the composed CMS provider's content search app for the provisioned Content index (Contentstack only)"
        )
      ),
      locales: Flag.String("locale").pipe(
        Flag.withDescription(
          "Limit provisioning to specific locales; defaults to the workspace locales"
        ),
        Flag.atLeast(0)
      ),
      ...runtimeEnvironmentDestinationFlags(),
    },
    ({
      dryRun,
      indexPrefix,
      installContentSearchApp,
      locales: requestedLocales,
      ...destinationFlags
    }) => {
      const locales =
        requestedLocales.length > 0 ? requestedLocales : localization.locales;
      const requestedIndexPrefix = Option.getOrUndefined(indexPrefix);
      return withCommandOutput(
        {
          context: `Algolia · ${locales.join(", ")} · index prefix ${requestedIndexPrefix ?? "none"}`,
          failureNote: searchOutput.failureNote,
          title: searchOutput.title,
        },
        (style) => {
          const provisionProgram = Effect.gen(function* () {
            if (installContentSearchApp) {
              yield* requireContentSearchAppHook(
                composition.content.installContentSearchApp
              );
            }
            const resolvedConfigProvider = yield* configProvider;
            const provider = Effect.succeed(resolvedConfigProvider);
            const contentProjection = yield* phase(
              searchOutput.projection,
              composition.content.createProjection(
                contentIndexName(requestedIndexPrefix),
                provider
              )
            );

            if (dryRun) {
              const plan = yield* createAlgoliaProvisioningPlan(
                requestedIndexPrefix,
                locales,
                contentProjection,
                composition.products?.storefronts,
                composition.products?.indexScope
              );
              yield* Console.log(
                renderReport(
                  {
                    ...plan,
                    sections: [
                      ...plan.sections,
                      {
                        facts: [
                          {
                            label: "Destination",
                            value: destinationFlags.store,
                          },
                          {
                            label: "Content write operations",
                            value:
                              composition.content.indexingOperations.join(", "),
                          },
                          {
                            label: "CMS app installation",
                            value: installContentSearchApp
                              ? "Requested for the selected CMS provider"
                              : appSetup,
                          },
                        ],
                        title: "Publication",
                      },
                    ],
                  },
                  style
                )
              );
              return;
            }

            const products =
              composition.products === undefined
                ? undefined
                : yield* phase(
                    searchOutput.commerce,
                    composition.products.prepare(provider)
                  );
            const provisioning = yield* provisionAlgolia({
              contentIndexingOperations: composition.content.indexingOperations,
              contentProjection,
              destination:
                runtimeEnvironmentDestinationFromFlags(destinationFlags),
              indexPrefix: requestedIndexPrefix,
              locales,
              products,
            }).pipe(Effect.provide(provisioningLayer(provider)));
            let contentSearchApp;
            if (installContentSearchApp) {
              const installHook = yield* requireContentSearchAppHook(
                composition.content.installContentSearchApp
              );
              contentSearchApp = yield* phase(
                searchOutput.app,
                installHook(
                  {
                    indexName: contentIndexName(
                      provisioning.receipt.indexPrefix
                    ),
                  },
                  Effect.succeed(
                    contentSearchAppConfigProvider(
                      provisioning.contentCredentials,
                      resolvedConfigProvider
                    )
                  )
                )
              );
            }
            const contentHandoff = composition.content.createIndexingHandoff(
              contentIndexName(provisioning.receipt.indexPrefix),
              {
                appInstalled: contentSearchApp !== undefined,
                configuredMappings: contentSearchApp?.configuredMappings,
                credentialsLocation: runtimeEnvironmentReceiptDescription(
                  provisioning.publication
                ),
              }
            );
            yield* Console.log(
              renderReport(
                searchProvisioningReport({
                  contentHandoff,
                  contentIndexNames: provisioning.contentIndexNames,
                  contentSearchApp,
                  hasCommerce: composition.products !== undefined,
                  publication: provisioning.publication,
                  receipt: provisioning.receipt,
                  runtimeEnvironment: provisioning.runtimeEnvironment,
                }),
                style
              )
            );
          });
          return asUserError(provisionProgram);
        }
      );
    }
  ).pipe(
    Command.withDescription(
      "Provision selected search resources and runtime credentials"
    )
  );

  const { reindex } = composition.content;
  const contentCommands = reindex
    ? [
        Command.make(
          "reindex",
          {
            dryRun: Flag.Boolean("dry-run").pipe(Flag.withDefault(false)),
            entry: Flag.String("entry").pipe(Flag.optional),
            locales: Flag.String("locale").pipe(
              Flag.withDescription(
                "Limit to a workspace locale. Repeat to select several. Defaults to all workspace locales."
              ),
              Flag.atLeast(0)
            ),
            type: Flag.String("type").pipe(Flag.optional),
          },
          ({ type, entry, locales, dryRun }) =>
            asUserError(
              Effect.gen(function* () {
                const report = yield* reindex(
                  {
                    dryRun,
                    entry: Option.getOrUndefined(entry),
                    locales,
                    type: Option.getOrUndefined(type),
                  },
                  yield* configProvider
                );
                yield* Console.log(report);
              })
            )
        ).pipe(
          Command.withDescription(
            "Index published content. Limit to --type or --entry. Use --dry-run to preview without writes."
          )
        ),
      ]
    : [];
  const generate = composition.products?.generateTypes;
  const additionalCommands =
    generate === undefined
      ? []
      : [
          Command.make("types", {}, () => Effect.void).pipe(
            Command.withDescription(
              "Search connector type-generation commands"
            ),
            Command.withSubcommands([
              Command.make("generate", {}, () =>
                asUserError(generate()).pipe(
                  Effect.andThen(
                    Console.log(
                      "Generated schema-backed Product types and transformation"
                    )
                  )
                )
              ),
            ])
          ),
        ];

  return Command.make("search", {}, () => Effect.void).pipe(
    Command.withDescription("Search provider administration commands"),
    Command.withSubcommands([
      provision,
      ...contentCommands,
      ...additionalCommands,
    ])
  );
};
