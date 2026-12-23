import { defineConfig } from "drizzle-kit";
import {
  Config,
  ConfigProvider,
  Effect,
  Option,
  Redacted,
  Schema,
} from "effect";

const url = Effect.runSync(
  Config.option(
    Config.schema(Schema.Redacted(Schema.NonEmptyString), "DATABASE_URL")
  ).parse(ConfigProvider.fromEnv())
);
if (Option.isNone(url)) {
  throw new Error(
    "Set DATABASE_URL in packages/db/.env or the environment before starting Drizzle Studio."
  );
}

// Studio inspects the connected database, independently of feature generation inputs.
export default defineConfig({
  dbCredentials: { url: Redacted.value(url.value) },
  dialect: "postgresql",
});
