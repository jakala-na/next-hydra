import { defaultLocale, locales } from "@repo/i18n/config";
import { cookies, draftMode } from "next/headers";
import { connection } from "next/server";

import { getCms } from "../client";
import { previewPaths } from "../extensions";
import { contentPath } from "../lib/paths";

export async function GET(request: Request) {
  await connection();
  const cms = await getCms();
  const { user } = await cms.auth({ headers: request.headers });
  if (!user) {
    return new Response("Editorial authentication required", { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const locale =
    locales.find((value) => value === params.get("locale")) ?? defaultLocale;
  const id = Number(params.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) {
    return new Response("Invalid document", { status: 400 });
  }
  const result = await cms.find({
    collection: "pages",
    draft: true,
    limit: 1,
    locale,
    overrideAccess: false,
    user,
    where: { id: { equals: id } },
  });
  const [page] = result.docs;
  if (!page) {
    return new Response("Document not found", { status: 404 });
  }
  const draft = await draftMode();
  draft.enable();
  // Explicit editorial locale wins over browser language negotiation on the
  // default locale's unprefixed route.
  const cookieStore = await cookies();
  cookieStore.set("NEXT_LOCALE", locale, { path: "/", sameSite: "lax" });
  const path = previewPaths[0]
    ? await previewPaths[0].enter(page, locale)
    : contentPath(page.slug, locale);
  return Response.redirect(new URL(path, request.url), 307);
}
