import { withAuth, getAuthRoutes } from "@repo/auth/server";
import { CustomerAccountPage as CompanyAccountPage } from "@repo/commerce-b2b/customer-account";
import { CustomerAccountPage as B2CAccountPage } from "@repo/commerce-b2c/customer-account";
import { hasLocale, setRequestLocale } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { notFound } from "next/navigation";

interface AccountRouteProps {
  readonly params: Promise<{ readonly locale: string }>;
}

export default async function Account({ params }: AccountRouteProps) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  // oxlint-disable-next-line typescript/no-deprecated -- Match the workspace's current locale route contract.
  setRequestLocale(locale);
  return (
    <B2CAccountPage
      locale={locale}
      auth={{ readSession: withAuth, routes: getAuthRoutes }}
      fallback={<CompanyAccountPage locale={locale} />}
    />
  );
}
