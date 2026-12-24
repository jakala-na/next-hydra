/*{% echo imports %}*/
import { handleCommercetoolsWebhook } from "./receiver";

export const handleCommerceEvent = async (request: Request) =>
  await handleCommercetoolsWebhook(request, [{/*{{ slots.consumers }}*/}]);
