import * as migration_20261224_014241_v4_initial from "./20261224_014241_v4_initial";
import * as migration_20261224_140357_portable_content from "./20261224_140357_portable_content";
/*{% echo imports %}*/
/*{% if enabled.search %}*/
import * as searchVisibility from "./20261224_190222_search_visibility";
/*{% endif %}*/

export const migrations = [
  {
    up: migration_20261224_014241_v4_initial.up,
    down: migration_20261224_014241_v4_initial.down,
    name: "20261224_014241_v4_initial",
  },
  {
    up: migration_20261224_140357_portable_content.up,
    down: migration_20261224_140357_portable_content.down,
    name: "20261224_140357_portable_content",
  },
  /*{% if enabled.search %}*/
  {
    name: "20261224_181532_search_entries",
    /*{% echo slots.search %}*/
  },
  {
    name: "20261224_190222_search_visibility",
    up: searchVisibility.up,
    down: searchVisibility.down,
  },
  /*{% endif %}*/
];
