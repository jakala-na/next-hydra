import "server-only";
import { createElement } from "react";
import type { ComponentType } from "react";

import type { Block } from "../lib/content";
import { componentFragments, componentMap } from "./component-registry";
import type { ComponentBaseProps } from "./types";

export { componentMap } from "./component-registry";

type Kind = Block["__typename"];
type DataMap = { [K in Kind]: Extract<Block, { __typename: K }> };
const renderers: {
  [K in Kind]: ComponentType<ComponentBaseProps<DataMap[K]>>;
} = componentMap;

function ComponentRenderer<K extends Kind>(
  props: ComponentBaseProps<DataMap[K] & { __typename: K }>
) {
  const { data } = props;
  if (!Object.hasOwn(renderers, data.__typename)) {
    return null;
  }
  return createElement(renderers[data.__typename], props);
}
ComponentRenderer.fragments = componentFragments;
export default ComponentRenderer;
