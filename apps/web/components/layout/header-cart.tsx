import { CartButtonClient } from "@repo/commerce-core/cart/cart-button";
import { storefrontPrefix } from "@repo/commerce-core/store/request";
import { ShoppingCart } from "lucide-react";
import { Suspense } from "react";

import { cartLinks } from "@/lib/cart-links";

async function StoreCartButton() {
  return (
    <CartButtonClient {...cartLinks} pathPrefix={await storefrontPrefix()} />
  );
}

export function HeaderCart() {
  return (
    <Suspense
      fallback={<ShoppingCart className="size-5 text-muted-foreground" />}
    >
      <StoreCartButton />
    </Suspense>
  );
}
