import { localization } from "@repo/site-config";
import { cookies, draftMode } from "next/headers";
import { NextResponse } from "next/server";

import { keys, previewPathKeys } from "../keys";
import { resolvePreview } from "./preview";

export async function GET(request: Request) {
  const config = keys();
  const token = config.CONTENTFUL_PREVIEW_TOKEN;
  const secret = config.CONTENTFUL_PREVIEW_SECRET;
  if (!token || !secret) {
    return new Response("Preview unavailable", { status: 404 });
  }
  const destination = await resolvePreview(
    new URL(request.url),
    {
      environment: config.CONTENTFUL_ENVIRONMENT,
      space: config.CONTENTFUL_SPACE_ID,
      token,
    },
    secret,
    localization.defaultLocale,
    previewPathKeys().CMS_HOMEPAGE_SLUG
  );
  if (!destination) {
    return new Response("Invalid preview request", { status: 401 });
  }
  const draft = await draftMode();
  draft.enable();
  if (process.env.NODE_ENV === "development") {
    const store = await cookies();
    const cookie = store.get("__prerender_bypass");
    if (cookie) {
      store.set({
        ...cookie,
        httpOnly: true,
        path: "/",
        sameSite: "none",
        secure: true,
      });
    }
  }
  const response = NextResponse.redirect(destination);
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
