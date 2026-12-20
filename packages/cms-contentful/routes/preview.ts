import { timingSafeEqual } from "node:crypto";

import { graphql } from "../graphql";
import { fetchGraphql } from "../lib/graphql";
import type { GraphqlTarget } from "../lib/graphql";

const previewQuery = graphql(`
  query PreviewEntry($id: String!, $locale: String!) {
    entryCollection(
      preview: true
      locale: $locale
      where: { sys: { id: $id } }
      limit: 1
    ) {
      items {
        __typename
        ... on LandingPage {
          path
        }
        ... on Article {
          path
        }
      }
    }
  }
`);

function authentic(secret: string, provided: string | null) {
  if (!provided || secret.length < 32) {
    return false;
  }
  const a = Buffer.from(secret);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function resolvePreview(
  url: URL,
  target: GraphqlTarget,
  secret: string,
  locale: string,
  homepagePath: string
) {
  const id = url.searchParams.get("id");
  if (
    !authentic(secret, url.searchParams.get("secret")) ||
    !id ||
    url.searchParams.get("locale") !== locale
  ) {
    return;
  }
  const data = await fetchGraphql(target, previewQuery, { id, locale }, true);
  const entry = data.entryCollection?.items[0];
  if (!entry || !("path" in entry) || !entry.path) {
    return;
  }
  const path = entry.path === homepagePath ? "/" : entry.path;
  if (!/^\/(?!\/)/u.test(path) || /[?#\\]/u.test(path)) {
    return;
  }
  const destination = new URL(path, url.origin);
  if (
    destination.origin !== url.origin ||
    destination.pathname.startsWith("//") ||
    destination.pathname.startsWith("/api/")
  ) {
    return;
  }
  return destination;
}
