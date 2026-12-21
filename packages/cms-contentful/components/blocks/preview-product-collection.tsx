"use client";

import { useContentfulLiveUpdates } from "@contentful/live-preview/react";
import { ProductCollectionLayout } from "@repo/design-system/components/commerce/blocks/product-collection";
import type { Locale } from "@repo/i18n";
import type { ComponentProps } from "react";

import type { ResultOf } from "../../graphql";
import type { ProductCollectionBlock } from "./product-collection-fragment";

// The server supplies the buyer-aware grid. A save refreshes its category and limit.
export function PreviewProductCollection({
  locale,
  data,
  ...props
}: Omit<ComponentProps<typeof ProductCollectionLayout>, "title"> & {
  data: ResultOf<typeof ProductCollectionBlock>;
  locale: Locale;
}) {
  const updated = useContentfulLiveUpdates(data, { locale });
  return <ProductCollectionLayout {...props} title={updated.title ?? ""} />;
}
