import type { AdminPermission } from "@repo/auth-contract/permissions/admin";

export interface AdminScreen {
  readonly title: string;
  readonly description: string;
  readonly href: string;
  readonly permissions: readonly AdminPermission[];
}

export const adminScreens: readonly AdminScreen[] = [];
