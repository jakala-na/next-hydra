import "@payloadcms/next/css";
import { RootLayout } from "@payloadcms/next/layouts";
import config from "@repo/cms/config";
import { importMap } from "@repo/cms/import-map";
import { serverFunction } from "@repo/cms/server-functions";
import type { ReactNode } from "react";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <RootLayout
      config={config}
      importMap={importMap}
      serverFunction={serverFunction}
    >
      {children}
    </RootLayout>
  );
}
