import type { ContentModel } from "@repo/cms-core";

import { baseModel } from "../recipe/model";

export const starterDirectory = `${import.meta.dirname}/../starter`;

export function contentfulModel(): ContentModel {
  return {
    ...baseModel,
    blockTypes: [...baseModel.blockTypes, "featured-articles"],
    locales: [baseModel.defaultLocale],
    systemPublicationDate: true,
  };
}
