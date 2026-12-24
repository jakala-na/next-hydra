import { robotsResponse } from "@repo/seo/robots";
import type { robotsTxt } from "@repo/seo/robots";

import { getContentScope, scopedLink } from "../lib/scope";

export const cmsRobots = (siteRobots: typeof robotsTxt) => async () => {
  const scope = await getContentScope();
  return scope.publicOrigin
    ? robotsResponse(
        new URL(scopedLink("/sitemap.xml", scope), scope.publicOrigin).href
      )
    : siteRobots();
};
