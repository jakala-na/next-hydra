import { robotsTxt } from "@repo/seo/robots";
/*{% echo imports %}*/

const [handler] = [
  /*{% echo slots.robots.open %}*/
  robotsTxt,
  /*{% echo slots.robots.close %}*/
] as const;

export { handler as GET };
