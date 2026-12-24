import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import type { Route } from "next";
import { redirect } from "next/navigation";

export const GET = async () => {
  const signInUrl = await getSignInUrl();
  // SAFETY: WorkOS hosts the sign-in page, so this is never an application route.
  redirect(signInUrl as Route);
};
