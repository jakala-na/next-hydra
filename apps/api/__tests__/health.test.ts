import { describe, expect, test } from "vitest";

import { GET } from "../app/health/route";

describe("API health", () => {
  test("Health Check", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("OK");
  });
});
