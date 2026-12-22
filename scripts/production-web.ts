import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";

export function prepareWebApp(
  t: TestContext,
  name: "cms-contentstack" | "cms-contentful"
) {
  const workspace = path.resolve("workspaces", name);
  execFileSync(
    "pnpm",
    ["--filter", "create-next-hydra", "compose", name, "--check"],
    { stdio: "inherit" }
  );
  // Keep the same depth under the workspace for Turbopack and relative
  // imports. Only the disposable copy receives fixture build output.
  const scratch = path.join(workspace, ".turbo");
  mkdirSync(scratch, { recursive: true });
  const dir = mkdtempSync(path.join(scratch, `${name}-cache-`));
  const processes: ReturnType<typeof spawn>[] = [];
  t.after(async () => {
    await Promise.all(
      processes.map(async (app) => {
        if (app.exitCode !== null || app.signalCode !== null) {
          return;
        }
        const exited = once(app, "exit");
        app.kill();
        await exited;
      })
    );
    rmSync(dir, { force: true, recursive: true });
  });
  const source = path.join(workspace, "apps/web");
  const cwd = dir;
  cpSync(source, cwd, {
    filter: (file) => {
      const basename = path.basename(file);
      return (
        !["node_modules", ".next", ".turbo"].includes(basename) &&
        !basename.startsWith(".env")
      );
    },
    recursive: true,
  });
  symlinkSync(
    path.join(source, "node_modules"),
    path.join(cwd, "node_modules"),
    "junction"
  );
  async function start(
    overrides: Record<string, string | undefined>,
    preload?: string
  ) {
    // Keep the event loop free to answer GraphQL calls during prerendering.
    const runNext = (...args: string[]) =>
      spawn(
        process.execPath,
        [
          ...(preload ? ["--import", preload] : []),
          "node_modules/next/dist/bin/next",
          ...args,
        ],
        {
          cwd,
          // Inherit the parent shell when launching Next, just as the CLI does.
          env: { ...process.env, ...overrides },
          stdio: ["ignore", "pipe", "inherit"],
        }
      );
    const build = runNext("build", "--turbopack");
    processes.push(build);
    build.stdout.pipe(process.stdout, { end: false });
    const result: unknown[] = await once(build, "exit");
    const [code] = result;
    assert.equal(code, 0, "Next production build failed");
    const app = runNext("start", "-H", "localhost", "-p", "0");
    processes.push(app);
    let output = "";
    for await (const chunk of app.stdout.iterator({ destroyOnReturn: false })) {
      output += String(chunk);
      const origin = /http:\/\/localhost:\d+/u.exec(output)?.[0];
      if (origin && output.includes("Ready in")) {
        app.stdout.resume();
        return origin;
      }
    }
    throw new Error(`Next failed to start: ${output}`);
  }

  return { dir, start };
}
