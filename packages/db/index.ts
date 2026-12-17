import * as PgClient from "@effect/sql-pg/PgClient";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { Config, Context, Layer } from "effect";

/** Shared connection infrastructure. Tables and domain adapters live in their owning packages. */
export class Database extends Context.Service<
  Database,
  PgDrizzle.EffectPgDatabase
>()("@repo/db/Database") {
  static readonly layerWithClient = Layer.effect(
    Database,
    PgDrizzle.makeWithDefaults({ paramsInErrors: false })
  );

  static readonly layer = Database.layerWithClient.pipe(
    Layer.provide(
      PgClient.layerConfig({
        maxConnections: Config.Number("DATABASE_POOL_SIZE").pipe(
          Config.withDefault(5)
        ),
        url: Config.Redacted("DATABASE_URL"),
      })
    )
  );

  static readonly layerWithConfig = (config: PgClient.PgPoolConfig) =>
    Database.layerWithClient.pipe(Layer.provide(PgClient.layer(config)));
}
