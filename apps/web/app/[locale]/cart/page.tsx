import { CartPage } from "@repo/commerce-core/cart/page";
import { hasLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";

import { cartLinks } from "@/lib/cart-links";

export default async function Page({ params }: PageProps<"/[locale]/cart">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  return <CartPage {...cartLinks} />;
}
