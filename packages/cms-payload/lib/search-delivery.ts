import { after } from "next/server";

import { getCms } from "../client";
import { contentDeliveries } from "../extensions";
import { withPendingContent } from "./delivery-context";

export async function withSearchDelivery<T>(run: () => Promise<T>) {
  if (!contentDeliveries.length) {
    return await run();
  }
  return await withPendingContent(run, (ids) => {
    after(async () => {
      await Promise.all(
        contentDeliveries.map(async (deliver) => {
          try {
            await deliver(ids);
          } catch {
            const cms = await getCms();
            cms.logger.error(
              "Search indexing failed. See Search indexing in Payload."
            );
          }
        })
      );
    });
  });
}
