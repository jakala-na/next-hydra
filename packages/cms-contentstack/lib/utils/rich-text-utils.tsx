import { jsonToHtml } from "@contentstack/json-rte-serializer";
import type { IJsonToHtmlOptions } from "@contentstack/json-rte-serializer";
import { Option, Schema } from "effect";
import parse, { domToReact, Element } from "html-react-parser";
import type { DOMNode, HTMLReactParserOptions } from "html-react-parser";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

const decodeReference = Schema.decodeUnknownOption(
  Schema.Struct({
    attrs: Schema.Struct({
      href: Schema.optional(Schema.NullOr(Schema.String)),
      type: Schema.String,
    }),
  })
);

type EmbeddedItem = {
  __typename: string;
  title?: string | null;
  url?: string | null;
};

type EmbeddedItemsConnection = {
  edges?:
    | ({
        node?: EmbeddedItem | null;
      } | null)[]
    | null;
};

/**
 * Process JSON RTE content with embedded entries and render as React components
 * @param jsonValue - The JSON RTE content
 * @param embeddedItems - The embedded items connection from GraphQL
 * @returns React nodes with embedded entry links as Next.js Link components
 */
export function renderRichText(
  jsonValue: unknown,
  embeddedItems?: EmbeddedItemsConnection | null
): ReactNode {
  if (jsonValue === undefined || jsonValue === null) {
    return null;
  }

  // Build a lookup map for embedded items
  const embeddedItemsArray =
    embeddedItems?.edges?.map((edge) => edge?.node).filter(Boolean) ?? [];

  // Track which embedded item we're currently rendering (for order-based matching)
  let embeddedItemIndex = 0;

  const jsonRteConfig: IJsonToHtmlOptions = {
    customElementTypes: {
      reference: (_attrs, child, jsonBlock) => {
        const reference = Option.getOrUndefined(decodeReference(jsonBlock));
        // Check if this is an embedded entry (not an asset)
        if (reference?.attrs.type === "entry") {
          const { href } = reference.attrs;

          // Try to get embedded item data from GraphQL
          const embeddedItem = embeddedItemsArray[embeddedItemIndex];
          if (embeddedItem) {
            embeddedItemIndex += 1;
          }

          // If we have GraphQL embedded item data with URL and title, use it
          if (embeddedItem?.url && embeddedItem?.title) {
            return `<a href="${embeddedItem.url}" class="embedded-entry-link" data-link-type="internal">${embeddedItem.title}</a>`;
          }

          // Fallback: use href from ContentStack JSON and title from embedded item
          if (href && embeddedItem?.title) {
            return `<a href="${href}" class="embedded-entry-link" data-link-type="internal">${embeddedItem.title}</a>`;
          }

          // Fallback: use href from ContentStack JSON with path as text
          if (href) {
            return `<a href="${href}" class="embedded-entry-link" data-link-type="internal">${child || href}</a>`;
          }

          // Final fallback: return child content
          return child || "";
        }

        // Assets keep the serializer's own markup.
        return jsonToHtml(jsonBlock);
      },
    },
  };

  const htmlString = jsonToHtml(jsonValue, jsonRteConfig);

  // Parse HTML and replace embedded entry links with Next.js Link components
  const options: HTMLReactParserOptions = {
    replace: (domNode) => {
      if (
        domNode instanceof Element &&
        domNode.name === "a" &&
        (domNode.attribs?.class?.includes("embedded-entry-link") ?? false)
      ) {
        const rawLinkHref = domNode.attribs.href;
        const href =
          rawLinkHref !== undefined && rawLinkHref !== "" ? rawLinkHref : "#";
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: Parsed HTML has only the node types DOMNode lists.
        const children = domNode.children as DOMNode[];

        return (
          // SAFETY: Editors choose the link, so no route type describes it.
          <Link href={href as Route} className="embedded-entry-link">
            {domToReact(children, options)}
          </Link>
        );
      }
    },
  };

  return parse(htmlString, options);
}
