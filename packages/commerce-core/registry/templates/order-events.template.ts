/*{% echo imports %}*/
import { handleOrderEvent } from "@repo/commerce-provider/orders/events";
const [receiveOrder] = [
  /*{% echo slots.receiver.open %}*/
  handleOrderEvent,
  /*{% echo slots.receiver.close %}*/
] as const;
export const POST = receiveOrder;
