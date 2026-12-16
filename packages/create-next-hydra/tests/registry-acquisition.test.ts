// oxlint-disable-next-line effecttsgo/node-builtin-import -- Exercise the live HTTP registry transport with a local server.
import { createServer } from "node:http";

import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Schema } from "effect";

import { Workspaces } from "../src/workspaces.ts";
import { liveWorkspace } from "./fixtures/live-workspace.ts";
import { fixture } from "./fixtures/workspace.ts";

it.live(
  "installs a published artifact without reading its authoring path from the local source",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { source, destination } = yield* fixture();
      const reference = yield* path.fromFileUrl(
        new URL("examples/registry/banner.json", import.meta.url)
      );
      const workspace = yield* (yield* Workspaces).fresh({
        destination,
        name: "campaign-site",
        selection: { addOns: [reference], providers: {} },
        source: { kind: "working-tree", root: source },
      });
      yield* workspace.materialize({ install: "skip" });
      expect(
        yield* fs.readFileString(`${destination}/apps/web/banner.ts`)
      ).toBe("export const banner = 'Campaign';\n");
      expect(yield* fs.exists(`${source}/remote/banner.ts`)).toBeFalsy();
    }).pipe(
      Effect.provide(liveWorkspace.pipe(Layer.provideMerge(NodeServices.layer)))
    )
);

it.live(
  "renders a hosted template with a contribution from another hosted recipe",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { destination, source } = yield* fixture();
      const templatePath = "blocks.template.ts";
      const messagePath = "messages/en-US.json";
      const navigationTarget = "apps/web/campaign-navigation.ts";
      const catalogTarget = "packages/i18n/messages/en-US.json";
      const responses = new Map<string, string>();
      const server = createServer((request, response) => {
        const body = responses.get(request.url ?? "");
        response.writeHead(body === undefined ? 404 : 200, {
          "Content-Type": "application/json",
        });
        response.end(body);
      });
      yield* Effect.acquireRelease(
        Effect.callback<void, Error>((resume) => {
          server.once("error", (error) => {
            resume(Effect.fail(error));
          });
          server.listen(0, "127.0.0.1", () => {
            resume(Effect.void);
          });
        }),
        () =>
          Effect.callback<void>((resume) => {
            server.close(() => {
              resume(Effect.void);
            });
          })
      );
      const address = yield* Schema.decodeUnknownEffect(
        Schema.Struct({ port: Schema.Number })
      )(server.address());
      const origin = `http://127.0.0.1:${address.port}`;
      responses.set(
        "/campaign.json",
        JSON.stringify({
          name: "remote-campaign",
          type: "registry:item",
          registryDependencies: [`${origin}/navigation.json`],
          meta: {
            nextHydra: { id: "example/add-on/campaign", kind: "add-on" },
            composition: {
              templates: [
                {
                  source: templatePath,
                  target: navigationTarget,
                  slots: { links: "members" },
                },
                {
                  source: messagePath,
                  target: catalogTarget,
                  slots: { messages: "json-object" },
                },
              ],
            },
          },
          files: [
            {
              path: templatePath,
              type: "registry:item",
              content:
                "/*{% echo imports %}*/\nexport const links = [/*{% echo slots.links %}*/];\n",
            },
            {
              path: messagePath,
              type: "registry:item",
              content: '{"base":"Base"}',
            },
          ],
        })
      );
      responses.set(
        "/navigation.json",
        JSON.stringify({
          name: "remote-campaign-navigation",
          type: "registry:item",
          meta: {
            nextHydra: {
              id: "example/recipe/campaign-navigation",
              kind: "recipe",
            },
            composition: {
              messageDirectory: "messages",
              slotBindings: [
                {
                  target: navigationTarget,
                  slot: "links",
                  module: "./campaign-link",
                  export: "campaignLink",
                },
              ],
            },
          },
          files: [
            {
              path: "campaign-link.ts",
              target: "~/apps/web/campaign-link.ts",
              type: "registry:file",
              content: 'export const campaignLink = "/campaign";\n',
            },
            {
              path: messagePath,
              type: "registry:item",
              content: '{"campaign":"Campaign"}',
            },
          ],
        })
      );

      const workspace = yield* (yield* Workspaces).fresh({
        destination,
        name: "campaign-site",
        selection: { addOns: [`${origin}/campaign.json`], providers: {} },
        source: { kind: "working-tree", root: source },
      });
      yield* workspace.materialize({ install: "skip" });

      const navigation = yield* fs.readFileString(
        `${destination}/${navigationTarget}`
      );
      expect(navigation).toContain(
        'import { campaignLink } from "./campaign-link";'
      );
      expect(navigation).toContain("export const links = [campaignLink];");
      expect(
        JSON.parse(yield* fs.readFileString(`${destination}/${catalogTarget}`))
      ).toEqual({
        base: "Base",
        campaign: "Campaign",
      });
      expect(
        yield* fs.readFileString(`${destination}/apps/web/campaign-link.ts`)
      ).toContain("/campaign");
      expect(
        yield* Effect.filter([templatePath, messagePath], (file) =>
          fs.exists(`${destination}/${file}`)
        )
      ).toStrictEqual([]);
    }).pipe(
      Effect.provide(liveWorkspace.pipe(Layer.provideMerge(NodeServices.layer)))
    )
);
