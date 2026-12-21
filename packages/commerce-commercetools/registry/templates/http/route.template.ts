/*{% echo imports %}*/
import { makeCommerceHttpLayer } from "@repo/commerce-provider/http/runtime";

import {
  CommerceBaseApp,
  orderPrograms,
  purchasingMode,
  storefrontHttp,
} from "@/lib/http-commerce";

export const commerceHttp = makeCommerceHttpLayer({
  ...storefrontHttp,
  commerceApp: CommerceBaseApp,
  orderPrograms,
  /*{% if enabled.permissionAdapter %}*/
  permissionAdapterLayer: {/*{{ slots.permissionAdapter }}*/},
  /*{% endif %}*/
  purchasingMode,
});
