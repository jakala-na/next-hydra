/*{% echo imports %}*/
import { handleOrderEvent } from "@repo/commerce-provider/orders/events";
export const runtime = "nodejs";
const [receiveOrder] = [
  /*{% echo slots.receiver.open %}*/
  handleOrderEvent,
  /*{% echo slots.receiver.close %}*/
] as const;
export const POST = receiveOrder;
