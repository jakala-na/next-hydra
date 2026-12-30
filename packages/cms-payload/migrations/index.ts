import * as migration_20261224_014241_v4_initial from "./20261224_014241_v4_initial";
import * as migration_20261224_140357_portable_content from "./20261224_140357_portable_content";
import * as migration_20261224_181532_search_entries from "./20261224_181532_search_entries";
import * as migration_20261224_190222_search_visibility from "./20261224_190222_search_visibility";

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
  {
    up: migration_20261224_181532_search_entries.up,
    down: migration_20261224_181532_search_entries.down,
    name: "20261224_181532_search_entries",
  },
  {
    up: migration_20261224_190222_search_visibility.up,
    down: migration_20261224_190222_search_visibility.down,
    name: "20261224_190222_search_visibility",
  },
];
