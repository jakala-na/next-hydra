import type { PageBlocks } from "../components/block-fragments";
import type { HeroBlock } from "../components/blocks/hero-fragment";
import type { RichText } from "../components/blocks/rich-text-fragment";
import type { ResultOf } from "../graphql";
import type { pageQuery, referencesQuery } from "./page-query";

type Pages = ResultOf<typeof pageQuery>;
export type LandingPage = NonNullable<
  NonNullable<Pages["landingPageCollection"]>["items"][number]
>;
export type ArticlePage = NonNullable<
  NonNullable<Pages["articleCollection"]>["items"][number]
>;
export type PageEntry = LandingPage | ArticlePage;
export type Block = ResultOf<typeof PageBlocks>;
export type Body = ResultOf<typeof RichText>["body"];
export type ImageData = ResultOf<typeof HeroBlock>["image"];

export type References = ResultOf<typeof referencesQuery>;
type Entry = NonNullable<
  NonNullable<References["entryCollection"]>["items"][number]
>;
type Asset = NonNullable<
  NonNullable<References["assetCollection"]>["items"][number]
>;
export type InlineReference =
  | Asset
  | Extract<Entry, { __typename: "Article" | "LandingPage" }>;
export type Reference = Block | InlineReference;

export function resolveEntry(data: Pages) {
  const entries = [
    ...(data.landingPageCollection?.items ?? []),
    ...(data.articleCollection?.items ?? []),
  ].filter((entry) => entry !== null);
  if (entries.length > 1) {
    throw new Error("Multiple published Contentful entries share a route.");
  }
  return entries[0];
}
