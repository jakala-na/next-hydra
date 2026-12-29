import type { NextRequest, NextResponse } from "next/server";
import type { Plugin } from "payload";

import type { CmsSearchCommandFactory } from "./cli/operations";
import { createCmsSearchCommand } from "./cli/search";
import type { ContentScope } from "./lib/scope";
import { searchPlugin } from "./search/plugin";
import { drainContentSearch } from "./search/tracker";

export const contentDeliveries: ((ids?: readonly number[]) => Promise<{
  drained: number;
  remaining: boolean;
}>)[] = [drainContentSearch];
export const cmsOperationScripts: Readonly<Record<string, string>> = {};
export const cmsSearchCommands: CmsSearchCommandFactory[] = [
  createCmsSearchCommand,
];
export const configPlugins: Plugin[] = [searchPlugin];
export const contentScopes: (() => Promise<ContentScope>)[] = [];
export const requestProxies: ((
  request: NextRequest
) => Promise<NextResponse | undefined>)[] = [];
export const previewPaths: {
  enter: (
    page: { id: number; slug: string },
    locale: string
  ) => Promise<string>;
  exit: (request: Request, enabled: boolean) => Promise<string>;
}[] = [];
