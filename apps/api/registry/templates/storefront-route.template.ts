/*{% echo imports %}*/
import { Layer } from "effect";
import { HttpRouter } from "effect/http";

const router = HttpRouter.toWebHandler(
  Layer.mergeAll(/*{% echo slots.layers %}*/),
  { disableLogger: true }
);

export const GET = async (request: Request) => await router.handler(request);
export const POST = GET;
export const PATCH = GET;
export const DELETE = GET;
