import { createHash } from "node:crypto";

import { makeJsonMigration } from "@repo/cli-core/json-migrations";
import type {
  ProvisioningReferences,
  ProvisionedResource,
} from "@repo/cli-core/json-migrations";
import { Effect, Schema } from "effect";
import type { Layer } from "effect";
import { DestinationError, MigrationDefinitionRegistry } from "migrate-sdk";
import type {
  AnySelfContainedMigrationDefinition,
  MigrationStore,
  MigrationStoreError,
} from "migrate-sdk";

import { ContentResource } from "./model";
import type { ContentProfile, CommerceReferences } from "./model";
import { entryIdentity } from "./profile";

export const ContentTask = Schema.Struct({
  key: Schema.NonEmptyString,
  phase: Schema.Literals([
    "model",
    "assets",
    "entries",
    "content",
    "navigation",
    "announcements",
    "publication",
  ]),
  sourceKey: Schema.NonEmptyString,
  locale: Schema.optionalKey(Schema.NonEmptyString),
});
export type ContentTask = typeof ContentTask.Type;
export interface ContentDestination {
  readonly target: string;
  readonly write: (
    task: ContentTask,
    profile: ContentProfile,
    previous?: ProvisionedResource
  ) => Effect.Effect<ContentResource, DestinationError>;
}
export function contentTasks(
  profile: ContentProfile
): ReadonlyArray<readonly [ContentTask["phase"], readonly ContentTask[]]> {
  const entries = [...profile.entries].sort(
    (a, b) =>
      Number(b.locale === profile.model.defaultLocale) -
      Number(a.locale === profile.model.defaultLocale)
  );
  const entryTasks = (phase: ContentTask["phase"]) =>
    entries.map((entry) => ({
      phase,
      sourceKey: entry.key,
      locale: entry.locale,
      key: entryIdentity(entry.key, entry.locale),
    }));
  return [
    [
      "model",
      [
        {
          phase: "model",
          sourceKey: profile.model.key,
          key: profile.model.key,
        },
      ],
    ],
    [
      "assets",
      profile.assets.map((asset) => ({
        phase: "assets",
        key: asset.key,
        sourceKey: asset.key,
      })),
    ],
    ["entries", entryTasks("entries")],
    ["content", entryTasks("content")],
    [
      "navigation",
      profile.navigation.map((menu) => ({
        phase: "navigation",
        key: entryIdentity(menu.key, menu.locale),
        sourceKey: menu.key,
        locale: menu.locale,
      })),
    ],
    [
      "announcements",
      profile.announcements.map((item) => ({
        phase: "announcements",
        key: entryIdentity(item.key, item.locale),
        sourceKey: item.key,
        locale: item.locale,
      })),
    ],
    ["publication", entryTasks("publication")],
  ];
}
/** Reuse SDK source discovery, tracking and execution, while each CMS owns its writes. */
export const makeContentRegistry = (
  profile: ContentProfile,
  destination: ContentDestination,
  store: Layer.Layer<MigrationStore, MigrationStoreError>,
  references: CommerceReferences,
  assetRevision: readonly string[]
) =>
  Effect.gen(function* () {
    const definitions: AnySelfContainedMigrationDefinition[] = [];
    const revision = createHash("sha256")
      .update(
        JSON.stringify(["cms-content-v1", profile, references, assetRevision])
      )
      .digest("hex");
    for (const [phase, items] of contentTasks(profile)) {
      const definition = yield* makeJsonMigration({
        id: profile.model.key + "-cms-" + phase,
        group: "cms-content",
        input: { schema: ContentTask, key: (task) => task.key, items },
        destination: {
          entity: ContentResource,
          reference: (resource) => resource,
          write: (task, _references, previous) =>
            destination.write(task, profile, previous),
        },
        store,
        revision,
        dependencies: definitions.slice(-1),
      });
      definitions.push(definition);
    }
    return MigrationDefinitionRegistry.make({ definitions });
  });
