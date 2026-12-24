import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { toUserError } from "@repo/cli-core/user-error";
import { Config, ConfigProvider, Effect, Option, Redacted } from "effect";

// oxlint-disable-next-line typescript/strict-void-return -- Node provides a custom promisified form of execFile.
const execute = promisify(execFile);

export type GenerateGraphql = (
  space: string,
  environment: string,
  delivery: Redacted.Redacted
) => Promise<void>;

// gql.tada scans the current directory for documents. Keep that scan scoped
// to the provider even when the CLI is invoked from another package.
export const generateGraphql: GenerateGraphql = async (
  space,
  environment,
  delivery
) => {
  const childEnv = await Effect.runPromise(
    Config.all({
      HOME: Config.option(Config.String("HOME")).pipe(
        Config.map(Option.getOrUndefined)
      ),
      NODE_ENV: Config.Literals(
        ["development", "production", "test"],
        "NODE_ENV"
      ).pipe(Config.withDefault("development" as const)),
      PATH: Config.option(Config.String("PATH")).pipe(
        Config.map(Option.getOrUndefined)
      ),
    }).parse(ConfigProvider.fromEnv())
  );
  await execute(process.execPath, ["scripts/gql-sync.ts"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: {
      CONTENTFUL_DELIVERY_TOKEN: Redacted.value(delivery),
      CONTENTFUL_ENVIRONMENT: environment,
      CONTENTFUL_SPACE_ID: space,
      ...childEnv,
    },
  });
};

export function syncGraphql(
  generate: GenerateGraphql,
  space: string,
  environment: string,
  delivery: Redacted.Redacted
) {
  return Effect.tryPromise({
    catch: () =>
      toUserError(
        new Error(
          "Contentful GraphQL generation failed. Check the space, environment, delivery token and GraphQL documents."
        )
      ),
    try: async () => {
      await generate(space, environment, delivery);
    },
  });
}
