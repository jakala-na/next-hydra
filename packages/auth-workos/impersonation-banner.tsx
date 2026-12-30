import { getTranslations } from "@repo/i18n";

import { getAuthRoutes, withAuth } from "./server";

export async function ImpersonationBanner() {
  const session = await withAuth();
  if (!session.actor) {
    return null;
  }
  const t = await getTranslations("web.header");
  const routes = await getAuthRoutes();
  return (
    <aside
      className="border-b bg-amber-100 p-3 text-black"
      aria-label={t("impersonation")}
    >
      {t("actingAs", {
        customer: session.user?.email ?? session.user?.id ?? t("user"),
        staff: session.actor.email ?? session.actor.subject ?? t("staff"),
      })}{" "}
      <a className="underline" href={routes.signOutHref}>
        {t("endImpersonation")}
      </a>
    </aside>
  );
}
