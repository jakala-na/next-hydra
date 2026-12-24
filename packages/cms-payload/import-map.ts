import { importMap as baseImportMap } from "./base-import-map";
import { searchAdminMap } from "./search/admin-map";

export const importMap = { ...baseImportMap, ...searchAdminMap };
