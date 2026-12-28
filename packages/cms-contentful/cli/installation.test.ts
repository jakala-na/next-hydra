import { generateKeyPairSync } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";

import { ClientRequestInterceptor } from "@mswjs/interceptors/ClientRequest";
import { jwtVerify } from "jose";
import {
  afterAll,
  beforeAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { contentfulModel } from "./content-model";
import {
  mockAppToken,
  mockEnvironment,
  runWith,
  starterContent,
  simulateSpace,
} from "./test-environment";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const key = privateKey.export({ format: "pem", type: "pkcs8" });
const endpoint =
  "https://api.contentful.com/spaces/space/environments/editorial/app_installations/app/access_tokens";
const token = mockAppToken();
const interceptor = new ClientRequestInterceptor();
const exchanges: Request[] = [];
let status = 201;
const target = {
  CONTENTFUL_ENVIRONMENT: "editorial",
  CONTENTFUL_SPACE_ID: "space",
};

describe("Contentful standalone app", () => {
  let directory: string;
  const settings = (file: string) => ({
    ...target,
    CONTENTFUL_APP_DEFINITION_ID: "app",
    CONTENTFUL_APP_PRIVATE_KEY_FILE: file,
  });
  let app: ReturnType<typeof settings>;
  beforeAll(() => {
    interceptor.apply();
    interceptor.on("request", ({ request, controller }) => {
      exchanges.push(request);
      controller.respondWith(
        Response.json(
          status === 201 ? { token } : { message: "private error details" },
          { status }
        )
      );
    });
  });

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), "contentful-key-"));
    const file = path.join(directory, "app.pem");
    writeFileSync(file, key, { mode: 0o600 });
    app = settings(file);
    status = 201;
    exchanges.length = 0;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    rmSync(directory, { force: true, recursive: true });
  });

  afterAll(() => {
    interceptor.dispose();
  });

  it("generates an in-memory token for each migration command", async () => {
    const { api, writes } = mockEnvironment();
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      expect(new Headers(init.headers).get("authorization")).toBe(
        `Bearer ${token}`
      );
      return api(url, init);
    });
    await runWith(app)("migrate", "plan");
    await runWith(app)("migrate", "status");
    expect(exchanges.map(({ method, url }) => [method, url])).toEqual([
      ["POST", endpoint],
      ["POST", endpoint],
    ]);
    const signed = exchanges[0]?.headers
      .get("authorization")
      ?.replace(/^Bearer /u, "");
    await expect(
      jwtVerify(signed ?? "", publicKey, {
        algorithms: ["RS256"],
        issuer: "app",
      })
    ).resolves.toMatchObject({ payload: { iss: "app" } });
    expect(writes).toEqual([]);
    expect(readdirSync(directory)).toEqual(["app.pem"]);
  });

  it("checks runtime credentials, profile and output before exchanging the key", async () => {
    const output = path.join(directory, "web.env");
    const args = ["provision", "--output", output, "--yes"];
    const credentials = {
      ...app,
      CONTENTFUL_DELIVERY_TOKEN: "delivery",
      CONTENTFUL_PREVIEW_TOKEN: "preview",
    };
    const run = runWith(credentials);
    const profile = path.join(directory, "profile");
    await run("data", "init", "--directory", profile);
    const { entries } = starterContent(contentfulModel());
    writeFileSync(
      path.join(profile, "entries.json"),
      JSON.stringify(
        entries.map((entry) =>
          entry.path === "/" ? { ...entry, path: "/welcome" } : entry
        )
      )
    );
    await expect(run(...args, "--directory", profile)).rejects.toThrow(
      "Expected a published homepage"
    );
    await expect(runWith(app)(...args)).rejects.toThrow("delivery and preview");
    await expect(
      run(...args, "--production-url", "http://example.org")
    ).rejects.toThrow("HTTPS origin");
    writeFileSync(output, "existing");
    await expect(run(...args)).rejects.toThrow(/already exists/u);
    expect(exchanges).toHaveLength(0);
  });

  it("provisions with one internal exchange and publishes only runtime credentials", async () => {
    const { writes, queries } = simulateSpace(
      token,
      target.CONTENTFUL_ENVIRONMENT
    );
    const output = path.join(directory, "web.env");
    const previewSecret = "p".repeat(32);
    await runWith({
      ...app,
      CONTENTFUL_DELIVERY_TOKEN: "delivery",
      CONTENTFUL_PREVIEW_SECRET: previewSecret,
      CONTENTFUL_PREVIEW_TOKEN: "preview",
    })(
      "provision",
      "--state-directory",
      path.join(directory, "state"),
      "--output",
      output,
      "--yes"
    );
    expect(exchanges).toHaveLength(1);
    expect(writes).toContain("/content_types/landingPage/published");
    expect(queries).toEqual({
      delivery: ["Bearer delivery"],
      preview: ["Bearer preview"],
    });
    const env = parseEnv(readFileSync(output, "utf-8"));
    expect(env).toEqual({
      ...target,
      CONTENTFUL_DELIVERY_TOKEN: "delivery",
      CONTENTFUL_PREVIEW_SECRET: previewSecret,
      CONTENTFUL_PREVIEW_TOKEN: "preview",
    });
  });

  it("refuses a target mismatch, a missing key or ambiguous credentials before signing", async () => {
    await expect(
      runWith(app)("migrate", "--space-id", "other")
    ).rejects.toThrow("conflicts");
    await expect(
      runWith({
        ...app,
        CONTENTFUL_APP_PRIVATE_KEY_FILE: path.join(directory, "missing"),
      })("migrate")
    ).rejects.toThrow("Cannot read");
    await expect(
      runWith({ ...app, CONTENTFUL_APP_ACCESS_TOKEN: mockAppToken() })(
        "migrate"
      )
    ).rejects.toThrow("Unset");
    expect(exchanges).toHaveLength(0);
  });

  it("sanitizes token exchange errors and leaves no output on failure", async () => {
    status = 403;
    const error = runWith(app)("migrate", "status");
    await expect(error).rejects.toThrow("Could not generate");
    await expect(error).rejects.not.toThrow("private error details");
    expect(readdirSync(directory)).toEqual(["app.pem"]);
  });
});
