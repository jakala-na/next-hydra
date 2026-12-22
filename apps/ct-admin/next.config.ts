import type { NextConfig } from "next";

import { publicKeys } from "./env";

const nextConfig: NextConfig = {
  // The document is proxied by Merchant Center; chunks belong to our host.
  assetPrefix: publicKeys().NEXT_PUBLIC_CT_ADMIN_URL,
  crossOrigin: "anonymous",
  // gql.tada uses the classic TypeScript API; the catalog alias has no native CLI entry.
  experimental: { useTypeScriptCli: false },
  // oxlint-disable-next-line require-await -- Next's configuration expects an async function.
  headers: async () => [
    {
      headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
      source: "/_next/static/:path*",
    },
  ],
  transpilePackages: ["@repo/commerce-commercetools"],
};

export default nextConfig;
