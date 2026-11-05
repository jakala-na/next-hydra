import type { Metadata } from "next";
import { connection } from "next/server";

export const metadata: Metadata = {
  description: "Merchant Center administration tools",
  title: "Commerce administration",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Render the public shell per request so Next attaches the CSP nonce.
  await connection();
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
