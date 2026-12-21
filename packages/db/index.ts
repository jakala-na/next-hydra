import { layer as pgLayer, layerConfig } from "@effect/sql-pg/PgClient";
import type { PgPoolConfig } from "@effect/sql-pg/PgClient";
import { makeWithDefaults } from "drizzle-orm/effect-postgres";
import type { EffectPgDatabase } from "drizzle-orm/effect-postgres";
import { Config, Context, Layer } from "effect";

/** Shared connection infrastructure. Tables and domain adapters live in their owning packages. */
export class Database extends Context.Service<Database, EffectPgDatabase>()(
  "@repo/db/Database"
) {
  static readonly layerWithClient = Layer.effect(
    Database,
    makeWithDefaults({ paramsInErrors: false })
  );

  static readonly layer = Database.layerWithClient.pipe(
    Layer.provide(
      layerConfig({
        maxConnections: Config.Number("DATABASE_POOL_SIZE").pipe(
          Config.withDefault(5)
        ),
        url: Config.Redacted("DATABASE_URL"),
      })
    )
  );

  static readonly layerWithConfig = (config: PgPoolConfig) =>
    Database.layerWithClient.pipe(Layer.provide(pgLayer(config)));
}
