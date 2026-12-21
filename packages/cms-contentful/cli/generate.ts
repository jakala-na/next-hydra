import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { toUserError } from "@repo/cli-core/user-error";
import { Effect, Redacted } from "effect";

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
  await execute(process.execPath, ["scripts/gql-sync.ts"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: {
      CONTENTFUL_DELIVERY_TOKEN: Redacted.value(delivery),
      CONTENTFUL_ENVIRONMENT: environment,
      CONTENTFUL_SPACE_ID: space,
      HOME: process.env.HOME,
      NODE_ENV: process.env.NODE_ENV,
      PATH: process.env.PATH,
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
