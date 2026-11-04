import { orderSubscription } from "../orders/subscription";
import catalogSubscription from "../product/subscription.json";
import { combineSubscriptions } from "./subscriptions";

/** The canonical checkout includes order processing; recipes select the installed consumers. */
export const commerceEventSubscription = combineSubscriptions([
  catalogSubscription,
  orderSubscription,
]);
