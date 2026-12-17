import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect } from "effect";
import { describe, expect, it, onTestFinished } from "vitest";

import { prepareRedirectTheme } from "./redirect-theme";

const settings = JSON.stringify({
  current: {
    storefront_hostname: "old.example.com",
    custom_redirects: "/old > /new",
    integrate_with_customer_accounts: true,
  },
});

/** Writes a theme that the test removes when it finishes. */
const createTheme = async () => {
  const root = await mkdtemp(path.join(tmpdir(), "redirect-theme-test-"));
  onTestFinished(async () => {
    await rm(root, { recursive: true, force: true });
  });
  const source = path.join(root, "source");
  await mkdir(path.join(source, "config"), { recursive: true });
  await mkdir(path.join(source, "layout"));
  await writeFile(
    path.join(source, "config/settings_schema.json"),
    JSON.stringify([{ settings: [{ id: "storefront_hostname" }] }])
  );
  await writeFile(path.join(source, "config/settings_data.json"), settings);
  await writeFile(
    path.join(source, "layout/theme.liquid"),
    "{{ content_for_layout }}"
  );
  return {
    source,
    output: path.join(root, "prepared"),
    origin: "https://frontend.example.com",
    dryRun: false,
  };
};

const readSettings = async (theme: string) =>
  await readFile(path.join(theme, "config/settings_data.json"), "utf-8");

describe("redirect theme preparation", () => {
  it("writes nothing in a dry run", async () => {
    const options = await createTheme();

    await expect(
      Effect.runPromise(prepareRedirectTheme({ ...options, dryRun: true }))
    ).resolves.toMatchObject({ dryRun: true });
    await expect(readSettings(options.output)).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("sets the storefront in a copy and keeps the source", async () => {
    const options = await createTheme();

    await Effect.runPromise(prepareRedirectTheme(options));

    await expect(readSettings(options.source)).resolves.toBe(settings);
    expect(JSON.parse(await readSettings(options.output))).toEqual({
      current: {
        storefront_hostname: "frontend.example.com",
        custom_redirects: "/old > /new",
        integrate_with_customer_accounts: true,
      },
    });
  });

  it("accepts an unchanged copy and refuses a changed one", async () => {
    const options = await createTheme();
    await Effect.runPromise(prepareRedirectTheme(options));

    await expect(
      Effect.runPromise(prepareRedirectTheme(options))
    ).resolves.toMatchObject({ idempotent: true });
    await writeFile(
      path.join(options.output, "layout/theme.liquid"),
      "changed"
    );
    await expect(
      Effect.runPromise(prepareRedirectTheme(options))
    ).rejects.toThrow(/changed/u);
  });

  it.each([
    "http://example.com",
    "https://user:pass@example.com",
    "https://example.com/path",
    "https://example.com:444",
  ])("rejects the origin %s before writing", async (origin) => {
    await expect(
      Effect.runPromise(
        prepareRedirectTheme({
          source: "/unused",
          output: "/unused-output",
          origin,
          dryRun: false,
        })
      )
    ).rejects.toThrow(/HTTPS origin/u);
  });
});
