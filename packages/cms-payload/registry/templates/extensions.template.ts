import type {
  CollectionConfig,
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  Plugin,
} from "payload";
import type { NextRequest, NextResponse } from "next/server";
import type { ContentScope } from "./lib/scope";
import type { CmsSearchCommandFactory } from "./cli/operations";
/*{% echo imports %}*/

export const extensionHooks: (CollectionAfterChangeHook &
  CollectionAfterDeleteHook)[] = [/*{% echo slots.hooks %}*/];
export const extensionCollections: CollectionConfig[] = [
  /*{% echo slots.collections %}*/
];
export const contentDeliveries: (() => Promise<{
  drained: number;
  remaining: boolean;
}>)[] = [/*{% echo slots.deliveries %}*/];
export interface CmsOperationScripts {
  readonly [name: string]: string;
}
export const cmsOperationScripts: CmsOperationScripts = Object.assign(
  {},
  ...[/*{% echo slots.scripts %}*/]
);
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
export const previewPaths: ((
  page: { id: number; slug: string },
  locale: string
) => Promise<string>)[] = [/*{% echo slots.previewPaths %}*/];
