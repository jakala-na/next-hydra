import { Effect, Redacted, Schema } from "effect";
import { describe, expect, it, vi } from "vitest";

import {
  makeWorkosSessionClaimsProvisioner,
  workosTemplateClaims,
} from "./session-claims-provisioning";

const definitions = [
  {
    metadataKey: "application_roles",
    name: "app_roles",
    replaces: ["app_permissions"],
  },
];
const secret = "workos-test-private-key";

describe("WorkOS session claim provisioning", () => {
  it("preserves native expressions, nested objects and strings", async () => {
    const claims = await Effect.runPromise(
      workosTemplateClaims(`{
      "full_name": "{{ user.first_name }} {{ user.last_name }}",
      "fallback": {{ user.metadata.nickname || 'A, B' }},
      "nested": {"items": [1, 2], "escaped": "a\\\"b"}
    }`)
    );
    expect(claims).toEqual({
      fallback: "{{ user.metadata.nickname || 'A, B' }}",
      full_name: '"{{ user.first_name }} {{ user.last_name }}"',
      nested: '{"items": [1, 2], "escaped": "a\\\"b"}',
    });
  });

  it("updates the environment template, verifies it and skips an identical rerun", async () => {
    let content =
      '{"app_permissions": {{ user.metadata.application_permissions }}, "locale": {{ user.metadata.locale || \'en\' }}}';
    const calls: string[] = [];
    const fetchApi = vi.fn<typeof fetch>(async (_url, init) => {
      calls.push(init?.method ?? "GET");
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        `Bearer ${secret}`
      );
      if (init?.method === "PUT") {
        const body = await new Response(init.body).text();
        ({ content } = Schema.decodeUnknownSync(
          Schema.fromJsonString(Schema.Struct({ content: Schema.String }))
        )(body));
      }
      return await Promise.resolve(Response.json({ content }));
    });
    const provisioner = makeWorkosSessionClaimsProvisioner(
      Redacted.make(secret),
      fetchApi
    );
    const receipt = await Effect.runPromise(
      provisioner.provision({ definitions, dryRun: false })
    );
    expect(receipt).toMatchObject({
      action: "updated",
      claims: ["app_roles"],
      removed: ["app_permissions"],
    });
    await expect(
      Effect.runPromise(workosTemplateClaims(content))
    ).resolves.toEqual({
      app_roles: "{{ user.metadata.application_roles }}",
      locale: "{{ user.metadata.locale || 'en' }}",
    });
    expect(calls).toEqual(["GET", "PUT", "GET"]);
    await expect(
      Effect.runPromise(provisioner.provision({ definitions, dryRun: false }))
    ).resolves.toMatchObject({ action: "unchanged" });
    expect(calls).toEqual(["GET", "PUT", "GET", "GET"]);
  });

  it("plans without writing, including when no template exists", async () => {
    const fetchApi = vi.fn<typeof fetch>(
      async () => await Promise.resolve(new Response(null, { status: 404 }))
    );
    const receipt = await Effect.runPromise(
      makeWorkosSessionClaimsProvisioner(
        Redacted.make(secret),
        fetchApi
      ).provision({ definitions, dryRun: true })
    );
    expect(receipt.action).toBe("planned");
    expect(fetchApi).toHaveBeenCalledOnce();
  });

  it.each([
    '{"x": 1, "x": 2}',
    "{% if user %}{}{% endif %}",
    '{"x": [1, 2}',
    '{"x": {{user.id} }',
  ])("rejects an ambiguous or unsupported template: %s", async (content) => {
    await expect(
      Effect.runPromise(workosTemplateClaims(content))
    ).rejects.toThrow("WorkOS JWT template");
  });

  it("reports safe provider diagnostics", async () => {
    const fetchApi = vi.fn<typeof fetch>(
      async () =>
        await Promise.resolve(
          Response.json({ message: secret }, { status: 403 })
        )
    );
    const error = await Effect.runPromise(
      makeWorkosSessionClaimsProvisioner(Redacted.make(secret), fetchApi)
        .provision({ definitions, dryRun: false })
        .pipe(Effect.flip)
    );
    expect(error.message).toContain("HTTP 403");
    expect(error.message).not.toContain(secret);
  });

  it("does not report success when the provider ignores an update", async () => {
    const fetchApi = vi.fn<typeof fetch>(
      async () => await Promise.resolve(Response.json({ content: "{}" }))
    );
    await expect(
      Effect.runPromise(
        makeWorkosSessionClaimsProvisioner(
          Redacted.make(secret),
          fetchApi
        ).provision({ definitions, dryRun: false })
      )
    ).rejects.toThrow("did not retain");
  });
});
