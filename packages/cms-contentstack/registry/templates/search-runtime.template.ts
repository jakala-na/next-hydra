import { searchableContentTypes } from "./search-content-types";
import { createContentSearchProjection as bindProjection } from "./search-projection";
/*{% echo imports %}*/

// Keep the CLI's ConfigProvider out of the cached search module.
export const createContentSearchProjection = bindProjection(
  searchableContentTypes
);
