import { graphql } from "../graphql";
import type { ResultOf } from "../graphql";
import { linkHref } from "../lib/fields";

export const CallToActionFields = graphql(`
  fragment CallToActionFields on CallToAction @_unmask {
    __typename
    sys {
      id
    }
    label
    externalUrl
    internalContent {
      __typename
      ... on Article {
        sys {
          id
        }
        path
      }
      ... on LandingPage {
        sys {
          id
        }
        path
      }
    }
  }
`);

export function callToAction(
  action: ResultOf<typeof CallToActionFields> | null | undefined
) {
  const title = action?.label?.trim();
  const path = action?.internalContent?.path;
  const href =
    path && /^\/(?![\\/])/u.test(path)
      ? path
      : linkHref.safeParse(action?.externalUrl).data;
  if (!title || !href || href.includes("\\")) {
    return;
  }
  return { href, title };
}
