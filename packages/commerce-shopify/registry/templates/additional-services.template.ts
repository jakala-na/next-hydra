import { Layer } from "effect";
/*{% echo imports %}*/

export const additionalCommerceServicesLayer = Layer.mergeAll(
  Layer.empty,
  ...[{/*{{ slots.layers }}*/}]
);
