import "@/app/[locale]/styles.css";
import { fonts } from "@repo/design-system/lib/fonts";
import { defaultLocale } from "@repo/i18n/config";
import { Suspense } from "react";
import type { ReactNode } from "react";

export const instant = false;
export const metadata = { robots: { index: false, follow: false } };

// Isolate storefront styles from the Payload admin document.
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang={defaultLocale} className={fonts}>
      <body>
        <Suspense fallback={null}>{children}</Suspense>
      </body>
    </html>
  );
}
