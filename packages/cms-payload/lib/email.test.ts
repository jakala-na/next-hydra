import { BasePayload } from "payload";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("editor email", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URI", "postgresql://localhost/editorial");
    vi.stubEnv(
      "PAYLOAD_SECRET",
      "verification-secret-with-at-least-32-characters"
    );
    vi.stubEnv("PAYLOAD_PUBLIC_URL", "https://editor.example.org");
    vi.stubEnv("PAYLOAD_STORAGE", "local");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("RESEND_TOKEN", "");
    vi.stubEnv("RESEND_FROM", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("leaves email to Payload's local default without credentials", async () => {
    const { default: pending } = await import("../config");
    const config = await pending;
    expect(config.email).toBeUndefined();
  });

  it("rejects incomplete sender configuration", async () => {
    vi.stubEnv("RESEND_FROM", "editor@example.org");
    await expect(import("../config")).rejects.toThrow("RESEND_TOKEN");
  });

  it("sends the editor's message through Resend and surfaces delivery failures", async () => {
    vi.stubEnv("RESEND_FROM", "editor@example.org");
    vi.stubEnv("RESEND_TOKEN", "re_example");
    const { default: pending } = await import("../config");
    const config = await pending;
    const adapter = await config.email;
    if (!adapter) {
      throw new Error("Expected an editor email adapter");
    }
    const email = adapter({ payload: new BasePayload() });
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ id: "delivery" }))
      .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));
    vi.stubGlobal("fetch", send);
    const message = {
      to: "recipient@example.org",
      subject: "Password reset",
      html: '<a href="https://editor.example.org/cms/reset/example">Reset</a>',
    };
    await email.sendEmail(message);
    const [url, options] = send.mock.calls[0] ?? [];
    expect(url).toBe("https://api.resend.com/emails");
    expect(new Headers(options?.headers).get("Authorization")).toBe(
      "Bearer re_example"
    );
    const sent: unknown = await new Response(options?.body).json();
    expect(sent).toMatchObject(message);
    expect(email.defaultFromAddress).toBe("editor@example.org");
    await expect(email.sendEmail(message)).rejects.toThrow("Unavailable");
  });
});
