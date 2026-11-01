import { describe, expect, it } from "vitest";

import { withConnectOrderEvents } from "./connect-events";

describe("optional Connect order event receiver", () => {
  it("delegates other configured event sources without reading Connect configuration", async () => {
    const requests: Request[] = [];
    const receive = withConnectOrderEvents(async (request) => {
      requests.push(request);
      return await Promise.resolve(new Response(null, { status: 204 }));
    });
    const request = new Request(
      "https://storefront.example.test/api/commerce/order-events",
      { body: "{}", method: "POST" }
    );
    const response = await receive(request);
    expect(response.status).toBe(204);
    expect(requests).toEqual([request]);
  });
});
