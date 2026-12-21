import { getNavigation as readNavigation } from "@repo/cms/layout";
import { cache } from "react";

// The header and both search slots share one read per locale in this render.
// Each CMS decides which reads can also be reused across requests.
export const getNavigation = cache(readNavigation);
