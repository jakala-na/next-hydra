import { commerceSearchIndexingSource } from "@repo/commerce-provider/cli";
/*{% echo imports %}*/

export const commerceSearch = {/*{{ slots.integration }}*/}(
  commerceSearchIndexingSource
);
