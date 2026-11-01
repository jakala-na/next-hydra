/*{% echo imports %}*/
import { handleOrderEvent } from "@repo/commerce-provider/orders/events";
export const runtime = "nodejs";
export const POST =
  /*{% echo slots.receiver.open %}*/ handleOrderEvent; /*{% echo slots.receiver.close %}*/
