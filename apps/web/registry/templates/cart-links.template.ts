/*{% echo imports %}*/
import type { CartFlyoutLinks } from "@repo/commerce-core/cart/cart-flyout";

export const cartLinks: CartFlyoutLinks = Object.assign(
  { productsHref: null },
  ...[/*{% echo slots.links %}*/]
);
