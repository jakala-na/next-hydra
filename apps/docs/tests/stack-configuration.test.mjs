import assert from "node:assert/strict";
import { test } from "node:test";

import {
  configure,
  createCommand,
  readConfiguration,
  resolveStack,
  stackUrl,
} from "../app/(home)/stack-configuration.ts";

/** @param {string} query Configurator options from a shared URL. */
const read = (query) => readConfiguration(new URLSearchParams(query));

await test("a shared link reopens the same selection and preview without tracking parameters", () => {
  const config = read(
    "project=b2b&cms=contentstack&auth=workos&commerce=commercetools&search=none&add-on=commerce-api&add-on=commerce-data&view=command&edit=addons&dry-run=1"
  );
  const url = new URL(
    stackUrl(config, "https://example.org/?utm_source=email", true)
  );
  assert.equal(url.hash, "#compose");
  assert.equal(url.searchParams.has("utm_source"), false);
  assert.deepEqual(readConfiguration(url.searchParams), config);
  const command = createCommand(config);
  assert.match(command, /--without search/u);
  assert.match(command, /--recipe administration.host=admin/u);
  assert.match(command, /--add-on commerce-commercetools-api/u);
  assert.match(command, /--yes --dry-run$/u);
});

await test("only recognized choices from a shared link can enter the command", () => {
  const config = read(
    "cms=other&auth=none&add-on=unknown&add-on=storybook&add-on=storybook&add-on=admin-app"
  );
  assert.deepEqual(config.addOns, ["storybook"]);
  assert.equal(
    createCommand(config),
    createCommand(read("cms=drupal&auth=none&add-on=storybook"))
  );
});

await test("switching stores keeps the commerce API and drops incompatible add-ons", () => {
  const config = read(
    "project=b2c&commerce=commercetools&add-on=commerce-api&add-on=commerce-fulfillment-admin"
  );
  const next = configure({
    ...config,
    stack: { ...config.stack, commerce: "shopify" },
  });
  assert.deepEqual(next.addOns, ["commerce-api"]);
  assert.match(createCommand(next), /--add-on commerce-shopify-api/u);
  assert.match(createCommand(next), /--recipe commerce.checkout=hosted/u);
});

await test("email preview follows the features that send email", () => {
  const config = read(
    "project=b2c&add-on=commerce-order-workflow&add-on=email-preview"
  );
  assert.match(createCommand(config), /--add-on email-preview/u);
  assert.deepEqual(
    configure({ ...config, addOns: ["email-preview"] }).addOns,
    []
  );
  assert.match(
    createCommand(read("project=b2b&add-on=email-preview")),
    /--add-on email-preview/u
  );
});

await test("support access supplies an admin host even on a content site", () => {
  const command = createCommand(
    read("auth=clerk&add-on=customer-impersonation&add-on=admin-app")
  );
  assert.match(command, /--without commerce/u);
  assert.match(command, /--recipe administration.host=admin/u);
  assert.match(command, /--add-on customer-impersonation/u);
  assert.doesNotMatch(command, /--add-on admin-app/u);
});

await test("the API host follows provider-specific workflow recipes", () => {
  const workflows = "project=b2c&add-on=commerce-order-workflow";
  const ct = resolveStack(read(`${workflows}&commerce=commercetools`));
  const shopify = resolveStack(read(`${workflows}&commerce=shopify`));
  assert.ok(ct.apps.includes("api"));
  assert.ok(ct.routes.includes("/webhooks/commercetools"));
  assert.deepEqual(shopify.apps, ["cli", "drupal", "web"]);
});

await test("one API app serves all selected routes, including implicit fulfillment", () => {
  const config = read(
    "project=b2c&commerce=commercetools&add-on=commerce-api&add-on=commerce-commercetools-checkout-api&add-on=commerce-fulfillment-admin&add-on=commerce-fulfillment-api"
  );
  const result = resolveStack(config);
  assert.deepEqual(result.apps, ["admin", "api", "cli", "drupal", "web"]);
  for (const path of [
    "/api/commerce",
    "/api/checkout",
    "/api/commerce/fulfillment",
  ]) {
    assert.ok(result.routes.includes(path));
  }
  assert.ok(result.items.includes("commerce-fulfillment-api"));
  assert.ok(!result.selection.addOns.includes("commerce-fulfillment-api"));
});

await test("Commerce API adds the API app for each provider, even without B2B", () => {
  for (const commerce of ["commercetools", "shopify"]) {
    const config = read(`project=b2c&commerce=${commerce}&add-on=commerce-api`);
    const preview = resolveStack(config);
    assert.ok(preview.apps.includes("api"));
    assert.ok(preview.routes.includes("/api/commerce/openapi.json"));
    assert.ok(preview.items.includes(`commerce-${commerce}-api`));
  }
});

await test("commercetools API choices stay independent when they share a host", () => {
  const endpoints = [
    ["commerce-api", "/api/commerce"],
    ["commerce-commercetools-checkout-api", "/api/checkout"],
    ["commerce-fulfillment-api", "/api/commerce/fulfillment"],
  ];
  /** @type {string[][]} */
  let combinations = [[]];
  for (const [id] of endpoints) {
    combinations = combinations.flatMap((ids) => [ids, [...ids, id]]);
  }
  for (const project of ["b2c", "b2b"]) {
    for (const selected of combinations) {
      const query = new URLSearchParams({ commerce: "commercetools", project });
      for (const id of selected) {
        query.append("add-on", id);
      }
      const config = readConfiguration(query);
      const { routes } = resolveStack(config);
      assert.deepEqual(config.addOns, selected);
      for (const [id, route] of endpoints) {
        assert.equal(
          routes.includes(route),
          config.addOns.includes(id),
          query.toString()
        );
      }
    }
  }
});
