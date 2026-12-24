import type { NextRequest, NextResponse } from "next/server";
import type {
  CollectionConfig,
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  Plugin,
} from "payload";

import type { CmsSearchCommandFactory } from "./cli/operations";
import { createCmsSearchCommand } from "./cli/search";
import { drainContentSearch } from "./lib/content-search";
import type { ContentScope } from "./lib/scope";
import { enqueueContentSearch, searchEvents } from "./lib/search-outbox";

export const extensionHooks: (CollectionAfterChangeHook &
  CollectionAfterDeleteHook)[] = [enqueueContentSearch];
export const extensionCollections: CollectionConfig[] = [searchEvents];
export const contentDeliveries: (() => Promise<{
  drained: number;
  remaining: boolean;
}>)[] = [drainContentSearch];
export const cmsOperationScripts: Readonly<Record<string, string>> = {};
export const cmsSearchCommands: CmsSearchCommandFactory[] = [
  createCmsSearchCommand,
];
export const configPlugins: Plugin[] = [];
export const contentScopes: (() => Promise<ContentScope>)[] = [];
export const requestProxies: ((
  request: NextRequest
) => Promise<NextResponse | undefined>)[] = [];
export const previewPaths: ((
  page: { id: number; slug: string },
  locale: string
) => Promise<string>)[] = [];
