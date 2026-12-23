import type { NextTask } from "@repo/cli-core/output-model";
import type { ContentIndexingOperation } from "@repo/search/content-indexing";
import type { ConfiguredContentSearchMapping } from "@repo/search/content-search-app";
import { Config, ConfigProvider, Effect } from "effect";
import type { Effect as EffectType } from "effect";

import type { SearchContentType } from "./recipe/search/types";
import {
  createContentSearchProjection,
  createContentstackSearchProjection,
} from "./search-projection";

export { createContentstackSearchProjection } from "./search-projection";
export type { ContentstackSearchProjectionOptions } from "./search-projection";

export const contentIndexingOperations = [
  "list-indices",
  "search",
  "upsert",
  "delete",
] as const satisfies readonly ContentIndexingOperation[];

export const createContentIndexingHandoff = (
  contentTypes: readonly SearchContentType[],
  indexName: string,
  context: {
    readonly appInstalled?: boolean;
    readonly credentialsLocation?: string;
    readonly configuredMappings?: readonly ConfiguredContentSearchMapping[];
  } = {}
) =>
  ({
    tasks: [
      ...(context.appInstalled
        ? []
        : [
            {
              detail: `Use ALGOLIA_APPLICATION_ID and ALGOLIA_CONTENT_WRITE_API_KEY from ${context.credentialsLocation ?? "the private search credential file"}. Set the destination index to "${indexName}". Choose --store local for manual setup, or --install-content-search-app to configure the app directly; Vercel sensitive keys cannot be read back.`,
              id: "cms.contentstack.configure-app",
              title: "Configure the Contentstack Algolia app",
              verify:
                "The app uses the provisioned index and scoped content write key.",
              where: "Contentstack > your stack > Algolia app",
            },
          ]),
      ...contentTypes
        .filter(
          (type) =>
            !context.configuredMappings?.some(
              (mapping) =>
                mapping.contentTypeUid === type.uid &&
                type.mappingFields.every((field) =>
                  mapping.fields.includes(field)
                )
            )
        )
        .map(
          (type): NextTask => ({
            detail: `Select ${type.label} (${type.uid}) for the branch and environment you index. Map fields ${type.mappingFields.join(", ")} to searchable text under ${type.searchTextRoot}. Match the branch and locale paths in Algolia > ${indexName} > Configuration > Searchable attributes.`,
            id: `cms.contentstack.mapping.${type.uid}`,
            title: `Configure content mappings: ${type.label}`,
            verify: `${type.label} has mappings for every locale passed to search provision.`,
            where: `Contentstack > Algolia app > mappings > ${type.uid}`,
          })
        ),
      ...contentTypes.flatMap((type) =>
        type.instructions.length
          ? [
              {
                detail: type.instructions.join(" "),
                id: `cms.contentstack.review.${type.uid}`,
                title: `Review content setup: ${type.label}`,
                verify: `Published ${type.label} entries contain the expected searchable content.`,
                where: `Contentstack > ${type.label} (${type.uid})`,
              },
            ]
          : []
      ),
      {
        detail:
          "Start the app's initial content sync. The app handles later publish and unpublish updates.",
        id: "cms.contentstack.initial-sync",
        title: "Run the initial content sync",
        verify: `Published entries appear in "${indexName}" in Algolia.`,
        where: "Contentstack > Algolia app",
      },
      {
        detail: `Inspect a published record from each configured content type: ${contentTypes.map(({ label, uid }) => `${label} (${uid})`).join(", ")}. Check objectID, _content_type, content.id, content.title, content.path, environment, and publish_details.locale. Map summary text to content.description when available. If content.image is included, it needs url and altText. Correct missing fields in the mappings and sync again.`,
        id: "cms.contentstack.verify-records",
        title: "Verify indexed content",
        verify:
          "Search returns a published entry from each intended content type with the expected title and working link in each provisioned locale.",
        where: `Algolia > ${indexName} > Browse`,
      },
    ],
    title: "Complete Content indexing in Contentstack",
  }) as const;

/** CLI composition that honors the command's ConfigProvider, including --env-file. */
export const loadContentSearchProjection = <E, R>(
  contentTypes: readonly SearchContentType[],
  indexName: string,
  configProvider: EffectType.Effect<ConfigProvider.ConfigProvider, E, R>
) =>
  Effect.gen(function* () {
    const branch = yield* Config.NonEmptyString("CONTENTSTACK_BRANCH").pipe(
      Config.withDefault("main")
    );
    const environment = yield* Config.NonEmptyString(
      "CONTENTSTACK_ENVIRONMENT"
    );

    return createContentstackSearchProjection({
      branch,
      contentTypes,
      environment,
      indexName,
    });
  }).pipe(Effect.provide(ConfigProvider.layer(configProvider)));

/** Both the web runtime and CLI bind the same materialized recipe definitions. */
export function createContentstackSearch(
  contentTypes: readonly SearchContentType[]
) {
  return {
    createContentIndexingHandoff: (
      indexName: string,
      context?: Parameters<typeof createContentIndexingHandoff>[2]
    ) => createContentIndexingHandoff(contentTypes, indexName, context),
    createContentSearchProjection: createContentSearchProjection(contentTypes),
    loadContentSearchProjection: <E, R>(
      indexName: string,
      configProvider: EffectType.Effect<ConfigProvider.ConfigProvider, E, R>
    ) => loadContentSearchProjection(contentTypes, indexName, configProvider),
  };
}
