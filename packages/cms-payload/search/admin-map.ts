import type { ImportMap } from "payload";

import { SearchAdmin, SearchNav } from "./admin";
import { SearchView } from "./view";

export const searchAdminMap: ImportMap = {
  "./search/admin#SearchAdmin": SearchAdmin,
  "./search/admin#SearchNav": SearchNav,
  "./search/view#SearchView": SearchView,
};
