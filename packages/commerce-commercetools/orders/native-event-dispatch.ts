import { Effect } from "effect";

import { CommercetoolsRestClient } from "../client/rest-client";
import type { orderEventFromMessage } from "./event";
import { dispatchOrderEvent } from "./workflow-dispatch";

/** A Payment is a separate resource; wake every Order that references it. */
export const dispatchNativeOrderEvent = (
  event: ReturnType<typeof orderEventFromMessage>,
  dispatch = dispatchOrderEvent
) =>
  Effect.gen(function* () {
    const resume = (id: string) =>
      Effect.tryPromise({
        catch: () => "unavailable" as const,
        try: async () => {
          await dispatch(id);
        },
      });
    if ("orderId" in event && event.orderId !== undefined) {
      yield* resume(event.orderId);
    } else if ("paymentId" in event && event.paymentId !== undefined) {
      const { apiRoot } = yield* CommercetoolsRestClient;
      let after: string | undefined;
      for (;;) {
        const cursor = after;
        const response = yield* Effect.tryPromise({
          catch: () => "unavailable" as const,
          try: async () =>
            await apiRoot
              .orders()
              .get({
                queryArgs: {
                  limit: 100,
                  sort: ["id asc"],
                  where: [
                    `paymentInfo(payments(id=${JSON.stringify(event.paymentId)}))`,
                    ...(cursor ? [`id>${JSON.stringify(cursor)}`] : []),
                  ],
                  withTotal: false,
                },
              })
              .execute(),
        });
        for (const order of response.body.results) {
          yield* resume(order.id);
        }
        if (response.body.results.length < 100) {
          break;
        }
        const last = response.body.results.at(-1)?.id;
        if (!last || (after && last <= after)) {
          return yield* Effect.fail("unavailable" as const);
        }
        after = last;
      }
    }
  });
