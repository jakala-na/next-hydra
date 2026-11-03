import { NextCommerce } from "@repo/commerce-core/bindings";
import { ProductSlug } from "@repo/commerce-core/product/identity";
import { ProductDiscovery } from "@repo/commerce-core/product/product-discovery";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import type { Locale } from "@repo/i18n/types";
import { Effect, Option, Schema } from "effect";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";

import { CommerceContextObservation } from "../commerce-context/commerce-context-observation";
import {
  toProductDetailMetadata,
  toProductDetailPresentation,
  toProductJsonLd,
} from "./presentation";
import { CommerceProductDetail } from "./product-detail-client";

interface ProductDetailBoundaryProps {
  readonly locale: Locale;
  readonly slug: string;
  readonly searchParams?: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}

const loadProductDetail = async ({
  locale,
  slug,
}: ProductDetailBoundaryProps) => {
  await connection();

  const productSlug = Schema.decodeUnknownSync(ProductSlug)(slug);
  const { product, store } = await NextCommerce.runPromise(
    Effect.gen(function* () {
      const context = yield* CommerceContext;
      const discovery = yield* ProductDiscovery;
      const discoveredProduct = yield* discovery.findBySlug(productSlug);

      return { product: discoveredProduct, store: context.store };
    }).pipe(NextCommerce.provide(locale))
  );

  if (Option.isNone(product)) {
    return notFound();
  }
  return { product: product.value, store };
};

export async function generateMetadataHandler(
  props: ProductDetailBoundaryProps
): Promise<Metadata> {
  const { product } = await loadProductDetail(props);
  return toProductDetailMetadata(product);
}

export async function ProductDetailPage(props: ProductDetailBoundaryProps) {
  const [{ product, store }, searchParams] = await Promise.all([
    loadProductDetail(props),
    props.searchParams,
  ]);
  const productJsonLd = toProductJsonLd(product);

  return (
    <>
      <CommerceContextObservation store={store} />
      <ArchitectureBoundary
        name="Product detail"
        description="Loads product pricing, availability, and variants for the current store and customer."
        caching="Uncached · per request"
        composition="commerce"
      >
        <script
          type="application/ld+json"
          // oxlint-disable-next-line react/no-danger -- JSON-LD requires a script body.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
        />
        <CommerceProductDetail
          {...toProductDetailPresentation(product, searchParams)}
        />
      </ArchitectureBoundary>
    </>
  );
}
