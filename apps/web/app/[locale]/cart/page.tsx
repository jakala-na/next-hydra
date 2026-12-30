import { CartPage } from "@repo/commerce-core/cart/page";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { cartLinks } from "@/lib/cart-links";

async function CartRoute({ params }: PageProps<"/[locale]/cart">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return <CartPage {...cartLinks} />;
}

export default function Page(props: PageProps<"/[locale]/cart">) {
  return (
    <Suspense fallback={null}>
      <CartRoute {...props} />
    </Suspense>
  );
}
