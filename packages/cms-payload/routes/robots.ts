import { robotsResponse } from "@repo/seo/robots";
import type { robotsTxt } from "@repo/seo/robots";

import { contentScopes } from "../extensions";

export const cmsRobots = (siteRobots: typeof robotsTxt) => async () => {
  const [resolver] = contentScopes;
  return resolver ? robotsResponse(await resolver.sitemapUrl()) : siteRobots();
};
