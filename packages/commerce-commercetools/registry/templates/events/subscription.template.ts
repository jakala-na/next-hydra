/*{% echo imports %}*/
import { combineSubscriptions } from "./subscriptions";

export const commerceEventSubscription = combineSubscriptions([
  {/*{{ slots.subscriptions }}*/},
]);
