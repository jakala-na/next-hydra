import * as migration_20261224_014241_v4_initial from "./20261224_014241_v4_initial";
import * as migration_20261224_140357_portable_content from "./20261224_140357_portable_content";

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
];
