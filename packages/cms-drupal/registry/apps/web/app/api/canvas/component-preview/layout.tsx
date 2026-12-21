import "@/app/[locale]/styles.css";
import { CmsLayoutIntegration } from "@repo/cms/layout";
import { NextIntlClientProvider } from "@repo/i18n";
import { routing } from "@repo/i18n/routing";
import { Suspense } from "react";
import type { ReactNode } from "react";

import { DocumentShell } from "@/components/layout/document-shell";

export const instant = false;

/**
 * Isolated document for Canvas Library thumbnails, outside the site chrome.
 * The draft integration reports the component's position to the editor,
 * which crops the thumbnail to it.
 */
export default function ComponentPreviewLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <DocumentShell lang={routing.defaultLocale}>
      <NextIntlClientProvider locale={routing.defaultLocale}>
        <Suspense fallback={null}>
          {children}
          <CmsLayoutIntegration />
        </Suspense>
      </NextIntlClientProvider>
    </DocumentShell>
  );
}
