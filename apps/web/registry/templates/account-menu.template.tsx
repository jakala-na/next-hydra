import "server-only";
import { getAuthRoutes, withAuth } from "@repo/auth/server";
import type { AccountMenuUser } from "@repo/design-system/components/layout/account-menu";
import { connection } from "next/server";
import type { ComponentType } from "react";

import { AccountMenuClient } from "./account-menu-client";
/*{% echo imports %}*/

type SignOutControlProps = {
  readonly href: string;
  readonly prepareSignOutAction?: () => Promise<void>;
  readonly redirectUrl?: string;
};

const signOutOptions: Omit<SignOutControlProps, "href"> = {
  /*{% echo slots.signOutOptions %}*/
};
const [SignOutControl]: readonly ComponentType<SignOutControlProps>[] = [
  /*{% echo slots.signOutControl %}*/
];

const toAccountMenuUser = (
  user: Awaited<ReturnType<typeof withAuth>>["user"]
): AccountMenuUser | null =>
  user
    ? {
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        profilePictureUrl: user.profilePictureUrl,
      }
    : null;

export async function AccountMenu() {
  await connection();
  const [routes, session] = await Promise.all([getAuthRoutes(), withAuth()]);

  return (
    <AccountMenuClient
      signInHref={routes.signInHref}
      signOutHref={routes.signOutHref}
      signOutControl={
        SignOutControl && session.user ? (
          <SignOutControl href={routes.signOutHref} {...signOutOptions} />
        ) : undefined
      }
      user={toAccountMenuUser(session.user)}
    />
  );
}

export function AccountMenuSkeleton() {
  return (
    <div
      aria-label="Loading account controls"
      className="flex h-8 items-center gap-2"
      role="status"
    >
      <span className="h-4 w-12 animate-pulse rounded bg-accent-foreground/15" />
      <span aria-hidden="true" className="hidden sm:inline">
        /
      </span>
      <span className="h-4 w-14 animate-pulse rounded bg-accent-foreground/15" />
    </div>
  );
}
