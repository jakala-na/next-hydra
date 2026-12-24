import * as migration_20261224_014242_v4_brands_initial from "./20261224_014242_v4_brands_initial";

export const migrations = [
  {
    up: migration_20261224_014242_v4_brands_initial.up,
    down: migration_20261224_014242_v4_brands_initial.down,
    name: "20261224_014242_v4_brands_initial",
  },
];
