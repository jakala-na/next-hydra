import { mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  generateOutput,
  generateSchema,
  generateTurbo,
} from "@gql.tada/cli-utils";
import { config } from "dotenv";

import { createDrupalTokenProvider } from "../auth.ts";
import { getDrupalAuthUri, getDrupalGraphqlUri } from "../keys.ts";

const tsconfig = fileURLToPath(new URL("../tsconfig.json", import.meta.url));
const schemaUrl = new URL("../gql/schema.graphql", import.meta.url);

function ensureStageSucceeded(stage: string): void {
  if (process.exitCode !== undefined && process.exitCode !== 0) {
    throw new Error(`${stage} failed`);
  }
}

export async function generateDrupalGraphql({
  authUri,
  graphqlUri,
  clientId,
  clientSecret,
}: {
  authUri: string;
  graphqlUri: string;
  clientId: string;
  clientSecret: string;
}): Promise<void> {
  const accessToken = createDrupalTokenProvider({
    authUri,
    credentials: { viewer: { clientId, clientSecret } },
  });
  const authorization = await accessToken("viewer");
  await mkdir(new URL("./", schemaUrl), { recursive: true });
  await generateSchema({
    headers: { Authorization: authorization },
    input: graphqlUri,
    output: fileURLToPath(schemaUrl),
    tsconfig,
  });
  ensureStageSucceeded("Drupal schema generation");

  await generateOutput({
    output: fileURLToPath(new URL("graphql-env.d.ts", schemaUrl)),
    tsconfig,
  });
  ensureStageSucceeded("gql.tada introspection generation");

  const cacheUrl = new URL("graphql-cache.d.ts", schemaUrl);
  await rm(cacheUrl, { force: true });
  await generateTurbo({
    failOnWarn: true,
    output: fileURLToPath(cacheUrl),
    tsconfig,
  });
  ensureStageSucceeded("gql.tada document cache generation");
}

if (import.meta.main) {
  try {
    config({ quiet: true });
    const {
      DRUPAL_AUTH_URI,
      DRUPAL_BASE_URL,
      DRUPAL_GRAPHQL_URI,
      DRUPAL_VIEWER_CLIENT_ID,
      DRUPAL_VIEWER_CLIENT_SECRET,
    } = process.env;
    if (
      !DRUPAL_BASE_URL ||
      !DRUPAL_VIEWER_CLIENT_ID ||
      !DRUPAL_VIEWER_CLIENT_SECRET
    ) {
      throw new Error("The Drupal GraphQL viewer configuration is incomplete");
    }
    await generateDrupalGraphql({
      authUri: getDrupalAuthUri({
        DRUPAL_AUTH_URI: DRUPAL_AUTH_URI || undefined,
        DRUPAL_BASE_URL,
      }),
      clientId: DRUPAL_VIEWER_CLIENT_ID,
      clientSecret: DRUPAL_VIEWER_CLIENT_SECRET,
      graphqlUri: getDrupalGraphqlUri({
        DRUPAL_BASE_URL,
        DRUPAL_GRAPHQL_URI: DRUPAL_GRAPHQL_URI || undefined,
      }),
    });
  } catch {
    process.stderr.write(
      "Drupal GraphQL generation failed. Check the endpoint, viewer credentials, and composed queries.\n"
    );
    process.exitCode = 1;
  }
}
