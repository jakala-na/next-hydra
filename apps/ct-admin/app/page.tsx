import { redirect } from "next/navigation";

import { applicationPath } from "@/lib/routing";

import { publicKeys } from "../env";

export default function Page() {
  const env = publicKeys();
  const projectKey = env.NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY;
  if (projectKey) {
    redirect(applicationPath(projectKey, env.NEXT_PUBLIC_CT_ADMIN_ENTRY_POINT));
  }
  return (
    <p>
      Configure NEXT_PUBLIC_CT_ADMIN_PROJECT_KEY or open the application from
      Merchant Center.
    </p>
  );
}
