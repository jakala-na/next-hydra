import type { NextCookieStore } from "@repo/actions/next-request";

import { CART_COOKIE_NAME } from "../cart/session";
import { CUSTOMER_COOKIE_NAME } from "./session-cookie";

export const LOGOUT_CONTINUATION_PATH = "/account/logout/continue";
export const LOGOUT_COMPLETION_PATH = "/account/logout/complete";

/** Only provider-owned cookies are discarded; site authentication ends through its own SDK. */
export const clearShopifyCookies = (
  cookies: NextCookieStore,
  request: Request
) => {
  const names = new Set([
    CART_COOKIE_NAME,
    ...Array.from(
      { length: 4 },
      (_, index) => `${CUSTOMER_COOKIE_NAME}.${index}`
    ),
    ...(request.headers.get("cookie") ?? "")
      .split(";")
      .map((part) => part.split("=", 1)[0]?.trim() ?? "")
      .filter((name) => /^shopify-cart(?:\.[a-f0-9]{20})?$/u.test(name)),
  ]);
  for (const name of names) {
    cookies.delete(name);
  }
};

export const isSameOriginLogout = (request: Request, origin: string) => {
  const source =
    request.headers.get("origin") ?? request.headers.get("referer");
  return (
    request.method === "POST" &&
    source !== null &&
    URL.parse(source)?.origin === origin
  );
};
