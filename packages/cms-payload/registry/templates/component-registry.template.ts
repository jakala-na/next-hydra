import type { ComponentType } from "react";
import type { BlockProps } from "./blocks/editorial";
/*{% echo imports %}*/

export const blockRenderers = {/*{% echo slots.blocks %}*/} satisfies Readonly<
  Record<string, ComponentType<BlockProps>>
>;
