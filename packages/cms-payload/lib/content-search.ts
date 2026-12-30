/* oxlint-disable no-await-in-loop -- Published reads and index reconciliation run in bounded, ordered batches. */

import { convertLexicalToPlaintext } from "@payloadcms/richtext-lexical/plaintext";
import type { Locale } from "@repo/i18n";
import { defaultLocale, locales } from "@repo/i18n/config";
import type { ContentIndexer } from "@repo/search/content-indexer";
import type {
  ContentSearchCard,
  ContentSearchDocument,
} from "@repo/search/contract";
import { z } from "zod";

import type { getCms } from "../client";
import type { Page } from "../payload-types";
import { pageIndexing } from "../search/options";
import { articleCardImage, imageProps } from "./media";
import { pagePath } from "./paths";

type MutableContentSearchCard = {
  -readonly [K in keyof ContentSearchCard]: ContentSearchCard[K];
};

export const contentObjectID = (id: number, locale: string) =>
  `pages:${id}:${locale}`;
export function contentSearchBatchSize(value = 100) {
  if (!Number.isInteger(value) || value < 1 || value > 1000) {
    throw new Error("Search batch size must be an integer between 1 and 1000");
  }
  return value;
}
function bodyText(page: Page) {
  if (page.kind === "article") {
    return page.body ? convertLexicalToPlaintext({ data: page.body }) : "";
  }
  return (page.blocks ?? [])
    .flatMap((block) => {
      if (block.blockType === "richText") {
        return [convertLexicalToPlaintext({ data: block.content })];
      }
      const text = [block.title, block.description];
      if (block.blockType === "hero") {
        text.push(
          block.tagline,
          ...(block.links ?? []).map((link) => link.label)
        );
      }
      return text;
    })
    .join(" ");
}

// Count escaped JSON bytes and preserve complete Unicode code points.
function fitText(text: string, budget: number) {
  let end = 0;
  let available = budget;
  for (const character of text) {
    available -= Buffer.byteLength(JSON.stringify(character)) - 2;
    if (available < 0) {
      break;
    }
    end += character.length;
  }
  return text.slice(0, end);
}
const recordBudget = z.coerce
  .number()
  .int()
  .min(1)
  .max(100_000)
  .default(10_000);

// Older versions and imported pages can omit the field. Only an explicit
// opt-out withdraws an otherwise published translation.
export function isSearchable(
  page: Pick<Page, "_status" | "includeInInternalSearch">
) {
  return page._status === "published" && page.includeInInternalSearch !== false;
}

export class SearchRecordTooLargeError extends Error {
  override name = "SearchRecordTooLargeError";
}

export function toContentSearchDocument(
  page: Page,
  locale: Locale
): ContentSearchDocument & { searchText: string } {
  if (!isSearchable(page)) {
    throw new Error(
      "Only published content included in internal search may be indexed"
    );
  }
  const bytes = recordBudget.parse(
    process.env.ALGOLIA_MAX_RECORD_BYTES || undefined
  );
  const image =
    page.kind === "article"
      ? articleCardImage(page.image)
      : imageProps(page.image);
  const contentCard: MutableContentSearchCard = {
    contentType: page.kind,
    id: String(page.id),
    path: pagePath(page.slug),
    summary: "",
    title: page.title,
  };
  if (page.publishedAt) {
    contentCard.publishedAt = page.publishedAt;
  }
  if (image) {
    contentCard.image = { ...image, altText: "" };
  }
  const document = {
    contentCard,
    locales: [locale],
    objectID: contentObjectID(page.id, locale),
    searchText: "",
  };
  const remaining = () => bytes - Buffer.byteLength(JSON.stringify(document));
  if (remaining() < 0) {
    throw new SearchRecordTooLargeError(
      `Payload page ${page.id} exceeds the ${bytes}-byte search record budget.`
    );
  }
  contentCard.summary = fitText(page.summary ?? "", remaining());
  if (image) {
    contentCard.image = {
      ...image,
      altText: fitText(image.altText, remaining()),
    };
  }
  document.searchText = fitText(
    bodyText(page).replaceAll(/\s+/gu, " ").trim(),
    remaining()
  );
  return document;
}

/** Re-reading published state makes autosave, rename and retry events idempotent. */
export async function reconcileContentSearch(
  ids: readonly number[],
  readPublished: (
    ids: readonly number[],
    locale: Locale
  ) => Promise<readonly Page[]>,
  writer: ContentIndexer,
  targets?: ReadonlySet<string>
) {
  const documents: ContentSearchDocument[] = [];
  const deleted: string[] = [];
  const oversized = new Set<string>();
  for (const locale of locales) {
    const selected = targets
      ? ids.filter((id) => targets.has(contentObjectID(id, locale)))
      : ids;
    if (!selected.length) {
      continue;
    }
    const pages = await readPublished(selected, locale);
    const published = new Map(
      pages.filter(isSearchable).map((page) => [page.id, page])
    );
    for (const id of selected) {
      const page = published.get(id);
      if (page) {
        try {
          documents.push(toContentSearchDocument(page, locale));
        } catch (error) {
          if (!(error instanceof SearchRecordTooLargeError)) {
            throw error;
          }
          oversized.add(contentObjectID(id, locale));
        }
      } else {
        deleted.push(contentObjectID(id, locale));
      }
    }
  }
  await writer.upsert(documents);
  await writer.delete(deleted);
  return oversized;
}

export const contentSearchIndexName = () =>
  process.env.ALGOLIA_CONTENT_INDEX_NAME ??
  `${process.env.ALGOLIA_INDEX_PREFIX ? `${process.env.ALGOLIA_INDEX_PREFIX}--` : ""}content`;

export async function readPublishedPages(
  cms: Awaited<ReturnType<typeof getCms>>,
  documentIds: readonly number[],
  locale: Locale
) {
  const { enabled, where } = pageIndexing(cms);
  if (!enabled || !documentIds.length) {
    return [];
  }
  const pages = await cms.find({
    collection: "pages",
    depth: 1,
    draft: false,
    fallbackLocale: defaultLocale,
    limit: documentIds.length,
    locale,
    overrideAccess: false,
    user: null,
    where: {
      id: { in: [...documentIds] },
      ...where,
    },
  });
  return pages.docs;
}

export interface SearchSelection {
  readonly ids?: readonly number[];
  readonly batchSize?: number;
}
