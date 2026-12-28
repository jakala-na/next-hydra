import { documentToReactComponents } from "@contentful/rich-text-react-renderer";
import { BLOCKS, INLINES, MARKS } from "@contentful/rich-text-types";
import type { Block as RichBlock, Inline } from "@contentful/rich-text-types";
import Image from "next/image";
import type { ReactNode } from "react";

import type { Body, InlineReference } from "../lib/content";
import { linkHref, readDocument } from "../lib/fields";
import { referenceTarget } from "../lib/references";
import type { Inspector } from "../lib/utils/live-preview-helper";

export function indexReferences(references: InlineReference[]) {
  const entries = new Map<
    string,
    Exclude<InlineReference, { __typename: "Asset" }>
  >();
  const assets = new Map<
    string,
    Extract<InlineReference, { __typename: "Asset" }>
  >();
  for (const ref of references) {
    if (ref.__typename === "Asset") {
      assets.set(ref.sys.id, ref);
    } else {
      entries.set(ref.sys.id, ref);
    }
  }
  return { assets, entries };
}

export interface RenderContext {
  links: ReturnType<typeof indexReferences>;
  localize: (href: string) => string;
  inspect?: Inspector;
}

export function richText(
  body: Body,
  { links: { entries, assets }, localize, inspect }: RenderContext,
  renderBlock: (id: string) => ReactNode
): ReactNode {
  const document = readDocument(body);
  if (!document) {
    return null;
  }
  function pageLink(node: RichBlock | Inline, label?: ReactNode): ReactNode {
    const entry = entries.get(referenceTarget(node)?.id ?? "");
    return entry?.path && /^\/(?![\\/])/u.test(entry.path) ? (
      <a
        href={localize(entry.path)}
        {...(label === undefined
          ? inspect?.(entry.sys.id, "title")
          : undefined)}
      >
        {label ?? entry.title}
      </a>
    ) : (
      (label ?? null)
    );
  }
  return documentToReactComponents(document, {
    renderMark: {
      [MARKS.BOLD]: (text) => <strong>{text}</strong>,
      [MARKS.ITALIC]: (text) => <em>{text}</em>,
    },
    renderNode: {
      [BLOCKS.EMBEDDED_ENTRY]: (node): ReactNode => {
        const target = referenceTarget(node);
        return target ? renderBlock(target.id) : null;
      },
      [BLOCKS.EMBEDDED_ASSET]: (node): ReactNode => {
        const asset = assets.get(referenceTarget(node)?.id ?? "");
        const width = asset?.width ?? 0;
        const height = asset?.height ?? 0;
        if (
          !asset ||
          width <= 0 ||
          height <= 0 ||
          !asset.url?.startsWith("https://images.ctfassets.net/")
        ) {
          return null;
        }
        return (
          <Image
            src={asset.url}
            sizes="(min-width: 48rem) 45rem, calc(100vw - 2rem)"
            width={width}
            height={height}
            {...inspect?.(asset.sys.id, "file", "Asset")}
            alt={asset.description ?? asset.title ?? ""}
          />
        );
      },
      [INLINES.EMBEDDED_ENTRY]: (node): ReactNode => pageLink(node),
      [INLINES.ENTRY_HYPERLINK]: pageLink,
      [INLINES.ASSET_HYPERLINK]: (node, children): ReactNode => {
        const asset = assets.get(referenceTarget(node)?.id ?? "");
        return asset?.url &&
          /^https:\/\/(?:images|assets|downloads|videos)\.ctfassets\.net\//u.test(
            asset.url
          ) ? (
          <a href={asset.url}>{children}</a>
        ) : (
          children
        );
      },
      [INLINES.HYPERLINK]: (node, children): ReactNode => {
        const href = linkHref.safeParse(node.data.uri).data;
        if (!href || href.includes("\\")) {
          return children;
        }
        return (
          <a href={href.startsWith("/") ? localize(href) : href}>{children}</a>
        );
      },
    },
  });
}
