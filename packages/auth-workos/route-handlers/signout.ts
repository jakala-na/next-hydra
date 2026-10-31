import { signOut } from "@workos-inc/authkit-nextjs";

import { createSignOutHandlers as makeSignOutHandlers } from "./signout-handlers";
import type { SignOutPreparation } from "./signout-handlers";

export type { SignOutPreparation } from "./signout-handlers";

export const createSignOutHandlers = (
  prepare?: SignOutPreparation["prepareSignOutForRequest"]
) => makeSignOutHandlers(prepare, signOut);

/** Admin and ordinary storefronts keep the native provider sign-out. */
export const GET = createSignOutHandlers().GET;
