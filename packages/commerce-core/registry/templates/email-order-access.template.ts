/*{% echo imports %}*/
import { handleEmailOrderAccess } from "@repo/commerce-core/orders/email-access";

export const runtime = "nodejs";
export const GET = handleEmailOrderAccess;
