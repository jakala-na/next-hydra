import type { Plugin } from "payload";
import type { NextRequest, NextResponse } from "next/server";
import type { ContentScope } from "./lib/scope";
import type { CmsSearchCommandFactory, TenantImports } from "./cli/operations";
/*{% echo imports %}*/

export const contentDeliveries: ((ids?: readonly number[]) => Promise<{
  drained: number;
  remaining: boolean;
}>)[] = [/*{% echo slots.deliveries %}*/];
export const contentTenants: TenantImports[] = [/*{% echo slots.tenants %}*/];
export const cmsSearchCommands: CmsSearchCommandFactory[] = [
  /*{% echo slots.searchCommands %}*/
];
export const configPlugins: Plugin[] = [/*{% echo slots.plugins %}*/];
export const contentScopes: (() => Promise<ContentScope>)[] = [
  /*{% echo slots.scopes %}*/
];
export const requestProxies: ((
  request: NextRequest
) => Promise<NextResponse | undefined>)[] = [/*{% echo slots.proxies %}*/];
export const previewPaths: {
  enter: (
    page: { id: number; slug: string },
    locale: string
  ) => Promise<string>;
  exit: (request: Request, enabled: boolean) => Promise<string>;
}[] = [/*{% echo slots.previewPaths %}*/];
