import { Layer } from "effect";
/*{% echo imports %}*/

export const additionalCommerceServicesLayer = Layer.mergeAll(
  /*{% if enabled.layers %}*/
  /*{% echo slots.layers | append: ',' %}*/
  /*{% endif %}*/
  Layer.empty
);
