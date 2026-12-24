import { Context, Effect, Layer, FileSystem, Path } from "effect";
import type { ConfigProvider } from "effect";
import type {
  AnySelfContainedMigrationDefinition,
  MigrationStore,
  MigrationStoreError,
  DestinationError,
} from "migrate-sdk";

export interface CommerceContentSource {
  readonly categoryKeys: readonly string[];
  readonly categoryMigrationId: string;
}
export interface CommerceContentMigrations {
  readonly target: string;
  readonly store: Layer.Layer<MigrationStore, MigrationStoreError>;
  readonly definitions: readonly AnySelfContainedMigrationDefinition[];
  readonly categories: AnySelfContainedMigrationDefinition;
}
interface CommerceMigrations<R> {
  readonly source: (
    directory: string
  ) => Effect.Effect<CommerceContentSource, DestinationError, R>;
  readonly prepare: (
    config: ConfigProvider.ConfigProvider,
    directory: string,
    stateDirectory: string,
    bindingsFile?: string
  ) => Effect.Effect<CommerceContentMigrations, DestinationError, R>;
}
export class CmsCommerceMigrations extends Context.Service<
  CmsCommerceMigrations,
  CommerceMigrations<never>
>()("@repo/cms-core/CmsCommerceMigrations") {
  static readonly layer = (
    migrations: CommerceMigrations<FileSystem.FileSystem | Path.Path>
  ) =>
    Layer.effect(
      CmsCommerceMigrations,
      Effect.gen(function* () {
        const services = Context.make(
          FileSystem.FileSystem,
          yield* FileSystem.FileSystem
        ).pipe(Context.add(Path.Path, yield* Path.Path));
        return CmsCommerceMigrations.of({
          prepare: (...args) =>
            Effect.provide(migrations.prepare(...args), services),
          source: (directory) =>
            Effect.provide(migrations.source(directory), services),
        });
      })
    );
}
