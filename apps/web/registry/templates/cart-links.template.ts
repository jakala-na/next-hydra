/*{% echo imports %}*/
import type { CartFlyoutLinks } from "@repo/commerce-core/cart/cart-flyout";

export const cartLinks: CartFlyoutLinks = {
  /*{% unless enabled.links %}*/
  productsHref: null,
  /*{% endunless %}*/
  /*{% if enabled.links %}*/
  /*{% echo slots.links | replace: ', ', ', ...' | prepend: '...' | append: ',' %}*/
  /*{% endif %}*/
};
