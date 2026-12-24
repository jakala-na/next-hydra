import type { Locale } from "@repo/i18n/types";
import type { ReactNode } from "react";

import type { ProductDetailPresentation } from "./presentation";

export interface ProductDetailExtensionProps {
  readonly locale: Locale;
  readonly product: ProductDetailPresentation;
}

/** Optional domain features install their own request-time PDP controls. */
export const ProductDetailExtensions = (
  _props: ProductDetailExtensionProps
): ReactNode => null;
