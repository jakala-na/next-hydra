import { fileURLToPath } from "node:url";

import { ConfigProvider, Effect, FileSystem, Path } from "effect";

const DEFAULT_ENV_FILE = fileURLToPath(new URL("../.env", import.meta.url));
const databaseKeys = new Set([
  "DATABASE_URI",
  "DATABASE_URI_UNPOOLED",
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
]);

export const loadCliConfigProvider = (envFile?: string) =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const inherited = ConfigProvider.fromEnv();
    const environmentFile =
      envFile === undefined
        ? DEFAULT_ENV_FILE
        : path.resolve(process.cwd(), envFile);

    if (envFile === undefined && !(yield* fileSystem.exists(environmentFile))) {
      return inherited;
    }

    const file = yield* ConfigProvider.fromDotEnv({ path: environmentFile });

    const [primary, fallback] =
      envFile === undefined ? [inherited, file] : [file, inherited];
    const combined = ConfigProvider.orElse(primary, fallback);
    // Aliases and direct migration connections must come from one source.
    for (const key of databaseKeys) {
      if ((yield* primary.load([key]))?.value) {
        return ConfigProvider.make((segments) =>
          databaseKeys.has(segments.join("_"))
            ? primary.load(segments)
            : combined.load(segments)
        );
      }
    }
    return combined;
  });
