import { commerceSearchIndexingSource } from "@repo/commerce-provider/cli";
/*{% echo imports %}*/

export const [commerceSearch] = [
  /*{% echo slots.integration.open %}*/
  /*{% echo slots.source.open %}*/ commerceSearchIndexingSource /*{% echo slots.source.close %}*/,
  /*{% echo slots.integration.close %}*/
] as const;
