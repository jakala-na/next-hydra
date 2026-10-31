import "server-only";
import { CustomerAccountPage as AccountPage } from "@repo/commerce-b2c/customer-account";
import type { CustomerAccountPageProps } from "@repo/commerce-b2c/customer-account";
import { NextCommerce } from "@repo/commerce-shopify/customer-account/bindings";
import type { Locale } from "@repo/i18n/types";
import { Effect } from "effect";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { ShopifyCustomerAccounts } from "./accounts";

/** Shopify supplies session handoff; Commerce B2C owns the account workflow and UI. */
export async function CustomerAccountPage({
  locale,
  auth,
}: {
  readonly locale: Locale;
  readonly auth: CustomerAccountPageProps["auth"];
}) {
  await connection();
  const session = await auth.readSession();
  if (!session.user) {
    const routes = await auth.routes();
    // SAFETY: The selected Auth Provider supplies its own sign-in route.
    redirect(routes.signInHref as Route);
  }
  const destination = await NextCommerce.runPromise(
    ShopifyCustomerAccounts.pipe(
      Effect.flatMap((accounts) =>
        accounts.checkoutDestination(`/${locale}/account`)
      )
    )
  );
  if (destination) {
    redirect(destination);
  }
  return <AccountPage locale={locale} auth={auth} />;
}
