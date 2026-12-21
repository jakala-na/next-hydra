import { redirect } from "next/navigation";

import { applicationPath } from "@/lib/routing";

export default function Page() {
  const projectKey = process.env.NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY;
  if (projectKey) {
    redirect(
      applicationPath(
        projectKey,
        process.env.NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT ?? "admin"
      )
    );
  }
  return (
    <p>
      Configure NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY or open the application from
      Merchant Center.
    </p>
  );
}
