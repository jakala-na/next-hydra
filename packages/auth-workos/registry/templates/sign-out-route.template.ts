/*{% echo imports %}*/
import { createSignOutHandlers } from "@repo/auth/route-handlers/signout";
import type { SignOutPreparation } from "@repo/auth/route-handlers/signout";

const preparation: SignOutPreparation = {/*{% echo slots.preparation %}*/};
export const { GET, POST } = createSignOutHandlers(
  preparation.prepareSignOutForRequest
);
