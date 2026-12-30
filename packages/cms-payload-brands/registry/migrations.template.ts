/*{% echo imports %}*/
import * as migration_20261224_014242_v4_brands_initial from "./20261224_014242_v4_brands_initial";
import * as migration_20261224_140429_portable_content from "./20261224_140429_portable_content";

export const migrations = [
  {
    up: migration_20261224_014242_v4_brands_initial.up,
    down: migration_20261224_014242_v4_brands_initial.down,
    name: "20261224_014242_v4_brands_initial",
  },
  {
    up: migration_20261224_140429_portable_content.up,
    down: migration_20261224_140429_portable_content.down,
    name: "20261224_140429_portable_content",
  },
  /*{% if enabled.commerce %}*/
  {
    name: "20261229_010000_product_collections",
    /*{% echo slots.commerce %}*/
  },
  /*{% endif %}*/
];
