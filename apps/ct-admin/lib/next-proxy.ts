import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { publicKeys } from "../env";
import { cloudHosts } from "./config";

export const merchantCenterProxy = (request: NextRequest) => {
  const env = publicKeys();
  const nonce = btoa(crypto.randomUUID());
  const assetOrigin = env.NEXT_PUBLIC_CT_ADMIN_URL
    ? new URL(env.NEXT_PUBLIC_CT_ADMIN_URL).origin
    : "'self'";
  const gateway = Object.entries(cloudHosts).find(
    ([cloud]) => cloud === env.NEXT_PUBLIC_CT_ADMIN_CLOUD
  );
  if (!gateway) {
    throw new Error("Unsupported Merchant Center cloud.");
  }
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${assetOrigin} 'nonce-${nonce}'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'unsafe-inline' ${assetOrigin}`,
    `connect-src 'self' https://mc-api.${gateway[1]}.commercetools.com${process.env.NODE_ENV === "development" ? " ws://localhost:3001" : ""}`,
    `font-src 'self' data: ${assetOrigin}`,
    `img-src 'self' data: ${assetOrigin}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  headers.set("x-nonce", nonce);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "same-origin");
  response.headers.set("X-Content-Type-Options", "nosniff");
  return response;
};
