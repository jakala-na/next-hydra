import {
  contentIndexingOperations,
  createContentIndexingHandoff,
  loadContentSearchProjection,
} from "@repo/cms/search";
import { createSearchCommand } from "@repo/search-provider/cli";
import type { ConfigProvider, Effect } from "effect";
/*{% echo imports %}*/

export const createWorkspaceSearchCommand = <E, R>(
  configProvider: Effect.Effect<ConfigProvider.ConfigProvider, E, R>
) =>
  createSearchCommand(configProvider, {
    content: {
      createIndexingHandoff: createContentIndexingHandoff,
      createProjection: loadContentSearchProjection,
      indexingOperations: contentIndexingOperations,
      /*{% if enabled.reindex %}*/
      /*{% echo slots.reindex | prepend: 'reindex: ' | append: ',' %}*/
      /*{% endif %}*/
      /*{% if enabled.contentSearchApp %}*/
      /*{% echo slots.contentSearchApp | prepend: 'installContentSearchApp: ' | append: ',' %}*/
      /*{% endif %}*/
    },
    /*{% if enabled.products %}*/
    /*{% echo slots.products | prepend: 'products: ' | append: ',' %}*/
    /*{% endif %}*/
  });
