import { cookies, draftMode } from "next/headers";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const draft = await draftMode();
  draft.disable();
  if (process.env.NODE_ENV === "development") {
    const store = await cookies();
    store.set("__prerender_bypass", "", {
      expires: new Date(0),
      httpOnly: true,
      path: "/",
      sameSite: "none",
      secure: true,
    });
  }
  const response = NextResponse.redirect(new URL("/", request.url));
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
