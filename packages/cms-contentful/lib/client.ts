import "server-only";
import type { AnyVariables, TypedDocumentNode } from "@urql/core";

import { keys } from "../keys";
import { fetchGraphql } from "./graphql";

export async function query<Data, Variables extends AnyVariables>(
  document: TypedDocumentNode<Data, Variables>,
  variables: NoInfer<Variables>,
  preview = false
) {
  const config = keys();
  const token = preview
    ? config.CONTENTFUL_PREVIEW_TOKEN
    : config.CONTENTFUL_DELIVERY_TOKEN;
  if (!token) {
    throw new Error("Missing Contentful preview token.");
  }
  return await fetchGraphql(
    {
      environment: config.CONTENTFUL_ENVIRONMENT,
      space: config.CONTENTFUL_SPACE_ID,
      token,
    },
    document,
    variables,
    preview
  );
}
