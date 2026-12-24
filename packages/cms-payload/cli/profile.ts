import { installedContentModel } from "@repo/cms-core";
import type {
  ContentProfile,
  ContentModel,
  ContentEntry,
  ContentDependencies,
  RichText,
  ContentBlock,
} from "@repo/cms-core";
import { defaultContent } from "@repo/cms-core/default-content";
import { linkPath } from "@repo/cms-core/profile";

import { pageBlocks } from "../blocks";
import { pagePath } from "../lib/paths";
import type { Page } from "../payload-types";

export function payloadModel(): ContentModel {
  const model = installedContentModel(
    pageBlocks.some((block) => block.slug === "productCollection")
  );
  return { ...model, blockTypes: [...model.blockTypes, "featured-articles"] };
}
export const starterContent = (model: ContentModel) =>
  defaultContent(model, ({ hero, guides }) => [hero, guides]);

function slugOf(path: string) {
  const slug = path.slice(1) || "home";
  if (pagePath(slug) !== path) {
    throw new Error("Payload reserves /home for the root page.");
  }
  return slug;
}

export function validatePayloadProfile(profile: ContentProfile) {
  const routes = new Map<string, string>();
  const publication = new Map<string, boolean>();
  const owners = new Map<string, string>();
  const images = new Map<string, string | undefined>();
  for (const entry of profile.entries) {
    const slug = slugOf(entry.path);
    if (
      (routes.has(entry.key) && routes.get(entry.key) !== slug) ||
      (owners.has(slug) && owners.get(slug) !== entry.key)
    ) {
      throw new Error(
        `Payload needs one unique path shared across translations of each entry: ${
          entry.key
        }`
      );
    }
    if (
      publication.has(entry.key) &&
      publication.get(entry.key) !== entry.published
    ) {
      throw new Error(
        `Payload translations share publication status: ${entry.key}`
      );
    }
    publication.set(entry.key, entry.published);
    routes.set(entry.key, slug);
    owners.set(slug, entry.key);
    if (entry.type === "article") {
      if (images.has(entry.key) && images.get(entry.key) !== entry.imageKey) {
        throw new Error(
          `Payload article translations share one image: ${entry.key}`
        );
      }
      images.set(entry.key, entry.imageKey);
    }
  }
  for (const asset of profile.assets) {
    if (!asset.alt[profile.model.defaultLocale]?.trim()) {
      throw new Error(`Missing default alt text for ${asset.key}`);
    }
  }
}

// Payload's generated Lexical types require a version on serialized nodes.
export function lexical(body: RichText): NonNullable<Page["body"]> {
  return {
    root: {
      type: "root",
      // oxlint-disable-next-line typescript/no-deprecated -- Required by the serialized Lexical node type.
      version: 1,
      direction: "ltr",
      format: "",
      indent: 0,
      children: body.map((node) => {
        const paragraph: Extract<
          NonNullable<Page["body"]>["root"]["children"][number],
          { type: "paragraph" }
        > = {
          type: "paragraph",
          // oxlint-disable-next-line typescript/no-deprecated -- Required by the serialized Lexical node type.
          version: 1,
          direction: "ltr",
          format: "",
          indent: 0,
          textFormat: 0,
          textStyle: "",
          children: node.children.map((span) => ({
            type: "text",
            text: span.text,
            version: 1,
            detail: 0,
            style: "",
            mode: "normal",
            format:
              (span.marks?.includes("bold") ? 1 : 0) +
              (span.marks?.includes("italic") ? 2 : 0),
          })),
        };
        return node.type === "heading"
          ? {
              ...paragraph,
              type: "heading",
              tag: `h${node.level ?? 2}` as const,
            }
          : paragraph;
      }),
    },
  };
}
const description = (body?: RichText) =>
  body
    ?.map((node) => node.children.map((span) => span.text).join(""))
    .join("\n\n");

export function entryData(
  entry: ContentEntry,
  profile: ContentProfile,
  dependencies: ContentDependencies
) {
  function mapBlock(block: ContentBlock): NonNullable<Page["blocks"]>[number] {
    switch (block.type) {
      case "rich-text": {
        return { blockType: "richText", content: lexical(block.body) };
      }
      case "hero": {
        return {
          blockType: "hero",
          title: block.title,
          description: description(block.body),
          tagline: block.tagline,
          image: block.imageKey
            ? Number(dependencies.assets[block.imageKey])
            : null,
          links: block.links?.map((link) => ({
            label: link.label,
            url: linkPath(profile, link, entry.locale),
          })),
        };
      }
      case "featured-articles": {
        return {
          blockType: "featuredArticles",
          title: block.title,
          description: description(block.body),
          articles: block.articleKeys.map((key) =>
            Number(dependencies.articles?.[key])
          ),
        };
      }
      case "product-collection": {
        return {
          blockType: "productCollection",
          title: block.title,
          description: description(block.body),
          categoryId: block.categoryKey
            ? dependencies.categories[block.categoryKey]
            : null,
          limit: block.limit,
        };
      }
      default: {
        throw new Error("Unsupported Payload block");
      }
    }
  }
  const base = {
    title: entry.title,
    slug: slugOf(entry.path),
    _status: entry.published ? ("published" as const) : ("draft" as const),
  };
  return entry.type === "article"
    ? {
        ...base,
        kind: "article" as const,
        body: lexical(entry.body),
        summary: entry.summary,
        image: entry.imageKey
          ? Number(dependencies.assets[entry.imageKey])
          : null,
      }
    : { ...base, kind: "landing" as const, blocks: entry.blocks.map(mapBlock) };
}
