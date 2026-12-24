import { cookies, draftMode } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export async function GET(req: NextRequest): Promise<NextResponse> {
  // Contentstack offers no way to check the live preview token here.
  const draft = await draftMode();
  draft.enable();

  // Set the __prerender_bypass as secure for local environment.
  // Will work only in next dev mode.
  // https://github.com/vercel/next.js/issues/49927
  if (process.env.NODE_ENV === "development") {
    const cookieStore = await cookies();
    const cookie = cookieStore.get("__prerender_bypass");
    cookieStore.set({
      httpOnly: true,
      name: "__prerender_bypass",
      path: "/",
      sameSite: "none",
      secure: true,
      value: cookie?.value ?? "",
    });
  }

  const url = req.nextUrl;
  const livePreviewToken = url.searchParams.get("live_preview");
  const pathname = url.searchParams.get("originalPathname");
  if (livePreviewToken && pathname) {
    // Redirect to original path redirected=true to prevent infinite redirects.
    url.searchParams.set("redirected", "true");
    url.searchParams.delete("originalPathname");
    const destination = new URL(
      `${pathname}?${url.searchParams.toString()}`,
      url.href
    );
    if (destination.origin === url.origin) {
      return NextResponse.redirect(destination);
    }
  }

  return NextResponse.json(
    { error: "A live preview token and a path on this site are required" },
    { status: 400 }
  );
}
