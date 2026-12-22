/* oxlint-disable no-console -- Schema synchronization reports progress. */

import path from "node:path";

import { generateOutput, generateSchema } from "@gql.tada/cli-utils";
import "dotenv/config";

import { publicKeys } from "../env.ts";
import { cloudHosts } from "../lib/config.ts";

const directory = path.resolve(import.meta.dirname, "..");

try {
  const cloudIdentifier = publicKeys().NEXT_PUBLIC_CT_ADMIN_CLOUD;
  const cloud = Object.entries(cloudHosts).find(
    ([identifier]) => identifier === cloudIdentifier
  );
  if (!cloud) {
    throw new Error(
      "Set NEXT_PUBLIC_CT_ADMIN_CLOUD to a supported Merchant Center cloud identifier."
    );
  }

  console.log("Fetching Merchant Center GraphQL schema…");
  await generateSchema({
    headers: { "X-Graphql-Target": "mc" },
    input: `https://mc-api.${cloud[1]}.commercetools.com/graphql`,
    output: path.join(directory, "gql/schema.graphql"),
    tsconfig: undefined,
  });

  console.log("Updating gql.tada schema types…");
  await generateOutput({
    disablePreprocessing: false,
    output: path.join(directory, "gql/mc-env.d.ts"),
    tsconfig: path.join(directory, "tsconfig.graphql.json"),
  });
} catch (error) {
  console.error("Merchant Center schema synchronization failed.", error);
  process.exitCode = 1;
}
