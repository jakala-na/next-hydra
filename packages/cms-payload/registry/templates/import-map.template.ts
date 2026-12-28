import type { ImportMap } from "payload";
import { importMap as baseImportMap } from "./base-import-map";
/*{% echo imports %}*/

const maps: ImportMap[] = [/*{% echo slots.maps %}*/];
export const importMap: ImportMap = { ...baseImportMap };
for (const map of maps) {
  Object.assign(importMap, map);
}
