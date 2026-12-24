import assert from "node:assert/strict";
// oxlint-disable-next-line vitest/no-import-node-test -- The docs package runs this suite with node --test.
import { test } from "node:test";

import { createStackBuilder, stackUrl } from "../app/(home)/stack-builder.ts";

const site = {
  cms: "journal",
  commerce: "none",
  auth: "none",
  search: "lookup",
};
const store = { ...site, commerce: "shop", auth: "accounts" };
const builder = createStackBuilder({
  slots: {
    cms: { options: ["journal", "archive"] },
    commerce: { options: ["none", "shop"] },
    auth: { options: ["none", "accounts"] },
    search: { options: ["none", "lookup"] },
  },
  defaults: { site, b2c: store, b2b: store },
  cards: ["reports", "tools", "export"].map((id) => ({
    id,
    label: id,
    hint: "",
  })),
  items: [
    {
      name: "base",
      dependencyOnly: false,
      targets: [
        "apps/web/package.json",
        "apps/web/app/[locale]/(site)/page.tsx",
        "apps/web/app/[locale]/(site)/posts/[slug]/page.tsx",
        "apps/api/app/(internal)/reports/[[...rest]]/route.ts",
        "apps/admin/app/(staff)/reports/page.tsx",
        "packages/editor/package.json",
      ],
    },
    {
      name: "results",
      dependencyOnly: false,
      targets: [
        "apps/web/package.json",
        "apps/web/app/[locale]/(search)/find/page.tsx",
      ],
    },
    { name: "tools", dependencyOnly: true, targets: [] },
  ],
  normalizeAddOn(id) {
    return id === "download" ? "export" : id;
  },
  resolve({ providers, addOns, project }) {
    if (
      providers.cms === "archive" &&
      (providers.search || addOns.includes("reports"))
    ) {
      return undefined;
    }
    const items = ["base", ...addOns];
    if (providers.search) {
      items.push("results");
    }
    if (addOns.includes("reports") || addOns.includes("tools")) {
      items.push("editor");
    }
    return {
      items,
      selection: {
        providers,
        addOns: [...addOns],
        recipes: { theme: ["bright", "compact"], layout: [project] },
      },
    };
  },
});

/** @param {string} query - Search parameters from the builder URL. */
const read = (query) => builder.readConfiguration(new URLSearchParams(query));

await test("formats selected providers, disabled slots and every resolved recipe as CLI flags", () => {
  const command = builder.createCommand(
    read("cms=journal&search=none&dry-run=1")
  );
  assert.match(command, /--cms journal\b/u);
  assert.match(command, /--without search\b/u);
  assert.doesNotMatch(command, /--search\b/u);
  assert.match(command, /--recipe theme=bright\b/u);
  assert.match(command, /--recipe theme=compact\b/u);
  assert.match(command, /--recipe layout=site\b/u);
  assert.match(command, /--yes --dry-run$/u);
});

await test("changing a provider drops incompatible choices and keeps independent ones", () => {
  const config = read("search=lookup&add-on=reports&add-on=export");
  assert.match(builder.createCommand(config), /--search lookup\b/u);
  assert.ok(config.addOns.includes("reports"));
  const changed = builder.configure({
    ...config,
    stack: { ...config.stack, cms: "archive" },
  });
  assert.equal(changed.stack.search, "none");
  assert.deepEqual(changed.addOns, ["export"]);
  assert.ok(!builder.addOnChoices(changed).some(({ id }) => id === "reports"));
});

await test("a dependency-only add-on is redundant only when its contribution is already present", () => {
  const reports = read("add-on=reports");
  const tools = builder.addOnChoices(reports).find(({ id }) => id === "tools");
  assert.equal(tools?.included, true);
  assert.deepEqual(read("add-on=tools&add-on=reports").addOns, ["reports"]);
  assert.match(
    builder.createCommand(read("add-on=tools")),
    /--add-on tools\b/u
  );
});

await test("shared URLs preserve the selection and command view but omit the editor tab and unrelated parameters", () => {
  const config = read(
    "project=b2c&search=none&add-on=export&edit=addons&view=command&dry-run=1"
  );
  const href = "https://example.org/?utm_source=email&add-on=old";
  const shared = new URL(stackUrl(config, href, true));
  assert.equal(shared.hash, "#compose");
  assert.ok(!shared.searchParams.has("utm_source"));
  assert.deepEqual(builder.readConfiguration(shared.searchParams), {
    ...config,
    showAddOns: false,
  });
  const editor = new URL(stackUrl(config, href));
  assert.deepEqual(builder.readConfiguration(editor.searchParams), config);
});

await test("unknown values and duplicate add-ons in pasted URLs cannot add command arguments", () => {
  const input = read(
    "cms=unknown&auth=--inject&add-on=ignored&add-on=download&add-on=download"
  );
  const command = builder.createCommand(input);
  assert.doesNotMatch(command, /unknown|--inject|ignored/u);
  assert.equal(command.match(/--add-on export\b/gu)?.length, 1);
  assert.equal(command, builder.createCommand(read("add-on=export")));
});

await test("changing project restores store defaults and clears commerce for a content site", () => {
  const shop = builder.configure({ ...read(""), project: "b2b" });
  assert.equal(shop.stack.commerce, store.commerce);
  assert.equal(shop.stack.auth, store.auth);
  const content = builder.configure({ ...shop, project: "site" });
  assert.equal(content.stack.commerce, "none");
});

await test("the preview deduplicates folders, normalizes route groups and omits unselected files", () => {
  const preview = builder.resolveStack(read("search=lookup"));
  assert.deepEqual(preview.apps, ["web"]);
  assert.deepEqual(preview.packages, ["editor"]);
  assert.deepEqual(preview.routes.web, ["/", "/find", "/posts/[slug]"]);
  assert.deepEqual(preview.routes.admin, ["/reports"]);
  assert.deepEqual(preview.routes.api, ["/reports"]);
  assert.deepEqual(builder.resolveStack(read("search=none")).routes.web, [
    "/",
    "/posts/[slug]",
  ]);
});
