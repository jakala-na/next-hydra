import { VB_EmptyBlockParentClass } from "@contentstack/live-preview-utils";
import { withListKeys } from "@repo/design-system/lib/with-list-keys";
import type { Locale } from "@repo/i18n";
import { createElement } from "react";
import type { ComponentProps, ReactNode } from "react";

import type { ResultOf } from "../graphql";
import type { LivePreviewHelper } from "../lib/utils/live-preview-helper";
import { componentFragments, componentMap } from "./component-registry";
import type { landingPageQuery } from "./pages/landing-page-query";

export { componentMap } from "./component-registry";

type ComponentKey = keyof typeof componentMap;
type DataMap = {
  [K in ComponentKey]: ComponentProps<(typeof componentMap)[K]>["data"];
};
type Block<K extends ComponentKey = ComponentKey> = {
  [P in K]: DataMap[P] & { __typename: P };
}[K];
export type DataWithTypename = Block | null;
type Page = NonNullable<
  NonNullable<ResultOf<typeof landingPageQuery>["all_landing_page"]>["items"]
>[number];
type ModularBlock = NonNullable<NonNullable<Page>["components"]>[number];
type Keys<T> = T extends object ? keyof T : never;
type Field<T, K extends PropertyKey> = T extends object
  ? K extends keyof T
    ? T[K]
    : never
  : never;
type ModularFields = {
  [K in Exclude<Keys<ModularBlock>, "__typename">]?: Field<ModularBlock, K>;
};
type CommonProps = {
  locale: Locale;
  livePreviewHelper?: LivePreviewHelper;
  skipParentProps?: boolean;
};
type Props = CommonProps &
  (
    | { dataType: "modularBlocks"; data: ModularBlock[] | null }
    | { dataType: "singleModularBlock"; data: ModularBlock }
    | { dataType?: "standalone"; data: DataWithTypename | DataWithTypename[] }
  );
const renderers: {
  [K in ComponentKey]: (props: {
    data: DataMap[K];
    locale: Locale;
    livePreviewHelper?: LivePreviewHelper;
  }) => ReactNode;
} = componentMap;

function renderBlock<K extends ComponentKey>(
  data: Block<K>,
  props: CommonProps
) {
  if (!Object.hasOwn(renderers, data.__typename)) {
    return null;
  }
  return createElement(renderers[data.__typename], {
    data,
    livePreviewHelper: props.livePreviewHelper,
    locale: props.locale,
  });
}

function isComponentKey(name: string): name is ComponentKey {
  return Object.hasOwn(componentMap, name);
}

function flattenFields(
  fields: ModularFields,
  livePreviewHelper?: LivePreviewHelper
) {
  return Object.entries(fields).flatMap(([name, data]) => {
    if (!data || !isComponentKey(name)) {
      return [];
    }
    return [
      {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- SAFETY: The GraphQL aliases match the keys of the component map, so a field's name determines its data. Object.entries loses that link.
        data: { ...data, __typename: name } as Block,
        livePreviewHelper: livePreviewHelper?.getNestedHelper(
          componentMap[name].contentField
        ),
      },
    ];
  });
}

function flattenModularBlock(
  block: ModularBlock,
  livePreviewHelper?: LivePreviewHelper
) {
  if (block === null || block === undefined) {
    return [];
  }
  const { __typename, ...fields } = block;
  return flattenFields(fields, livePreviewHelper);
}

/** Query-derived block data keeps the selected typename and fragment correlated. */
export default function ComponentRenderer(props: Props) {
  if (props.data === null || props.data === undefined) {
    return null;
  }
  if (props.dataType === "modularBlocks") {
    if (props.data.length === 0) {
      return (
        <div
          {...props.livePreviewHelper?.getParentProps()}
          className={VB_EmptyBlockParentClass}
        />
      );
    }
    const blocks = props.data.flatMap((block, index) =>
      flattenModularBlock(
        block,
        props.livePreviewHelper?.getNestedHelper(`${index}`)
      )
    );
    return (
      <div {...props.livePreviewHelper?.getParentProps()}>
        {withListKeys(blocks, (block) => block.data.__typename).map(
          ({ item: block, key }, index) => (
            <div key={key} {...props.livePreviewHelper?.getProps(`${index}`)}>
              <ComponentRenderer
                data={block.data}
                locale={props.locale}
                livePreviewHelper={block.livePreviewHelper}
                skipParentProps
              />
            </div>
          )
        )}
      </div>
    );
  }
  if (props.dataType === "singleModularBlock") {
    const [block] = flattenModularBlock(props.data, props.livePreviewHelper);
    return block
      ? renderBlock(block.data, {
          ...props,
          livePreviewHelper: block.livePreviewHelper,
        })
      : null;
  }
  if (Array.isArray(props.data)) {
    return withListKeys(props.data, (data) => data?.__typename ?? "empty").map(
      ({ item: data, key }, index) =>
        data ? (
          <ComponentRenderer
            key={key}
            data={data}
            locale={props.locale}
            livePreviewHelper={props.livePreviewHelper?.getNestedHelper(
              `${index}`
            )}
          />
        ) : null
    );
  }
  const content = renderBlock(props.data, props);
  const parentProps = props.skipParentProps
    ? undefined
    : props.livePreviewHelper?.getParentProps();
  return (
    <div className="component-renderer-wrapper" {...parentProps}>
      {content}
    </div>
  );
}

ComponentRenderer.fragments = componentFragments;
