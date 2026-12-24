import type { ImportMap } from "payload";
import { importMap as baseImportMap } from "./base-import-map";
/*{% echo imports %}*/

export const importMap: ImportMap = Object.assign(
  {},
  baseImportMap,
  ...[/*{% echo slots.maps %}*/]
);
