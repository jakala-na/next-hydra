/*{% echo imports %}*/
import { Layer } from "effect";
import { HttpRouter } from "effect/http";

const router = HttpRouter.toWebHandler(
  Layer.mergeAll(/*{% echo slots.layers %}*/),
  { disableLogger: true }
);

export const GET = async (request: Request) => {
  const response = await router.handler(request);
  response.headers.set("cache-control", "private, no-store");
  return response;
};
export const POST = GET;
