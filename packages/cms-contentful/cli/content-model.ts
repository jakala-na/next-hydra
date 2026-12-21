import type { ContentModel } from "@repo/cms-core";
import { defaultContent } from "@repo/cms-core/default-content";

import { baseModel, homepage } from "../recipe/homepage";

export function contentfulModel(): ContentModel {
  return {
    ...baseModel,
    blockTypes: [...baseModel.blockTypes, "featured-articles"],
    locales: [baseModel.defaultLocale],
  };
}

export const starterContent = (model: ContentModel) =>
  defaultContent(model, homepage);
