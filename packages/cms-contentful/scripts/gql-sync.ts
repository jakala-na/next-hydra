import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import {
  generateOutput,
  generateSchema,
  generateTurbo,
} from "@gql.tada/cli-utils";
import { config } from "dotenv";

const tsconfig = fileURLToPath(new URL("../tsconfig.json", import.meta.url));
const schemaUrl = new URL("../gql/schema.graphql", import.meta.url);

function ensureStageSucceeded(stage: string): void {
  if (process.exitCode !== undefined && process.exitCode !== 0) {
    throw new Error(`${stage} failed`);
  }
}

export function deliveryGraphqlUrl(space: string, environment: string) {
  return new URL(
    `https://graphql.contentful.com/content/v1/spaces/${encodeURIComponent(space)}/environments/${encodeURIComponent(environment)}`
  );
}

export async function generateContentfulGraphql(
  url: URL,
  deliveryToken: string
): Promise<void> {
  await mkdir(new URL("./", schemaUrl), { recursive: true });
  await generateSchema({
    headers: { Authorization: `Bearer ${deliveryToken}` },
    input: url.href,
    output: fileURLToPath(schemaUrl),
    tsconfig,
  });
  ensureStageSucceeded("Contentful schema generation");
  // Contentful adds space-specific editor links to generated type descriptions.
  // Keep the content type IDs useful without tying the scaffold to that space.
  const schema = await readFile(schemaUrl, "utf-8");
  await writeFile(
    schemaUrl,
    schema.replaceAll(
      /^\[See type definition\]\(https:\/\/app\.contentful\.com\/spaces\/[^/\s]+\/content_types\/(?<id>[^)\s]+)\)$/gmu,
      "Contentful content type $<id>"
    )
  );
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
      CONTENTFUL_SPACE_ID: space,
      CONTENTFUL_DELIVERY_TOKEN: deliveryToken,
      CONTENTFUL_ENVIRONMENT: environment = "master",
    } = process.env;
    if (!space || !deliveryToken || !environment) {
      throw new Error("The GraphQL delivery configuration is incomplete");
    }
    await generateContentfulGraphql(
      deliveryGraphqlUrl(space, environment),
      deliveryToken
    );
  } catch {
    process.stderr.write(
      "Contentful GraphQL generation failed. Check the space, environment, delivery credentials and composed documents.\n"
    );
    process.exitCode = 1;
  }
}
