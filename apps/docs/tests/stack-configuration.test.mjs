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

await test("Contentful selects the matching homepage and supports optional Algolia indexing", () => {
  for (const project of ["site", "b2c", "b2b"]) {
    const query = `cms=contentful&project=${project}`;
    const config = read(query);
    const { items } = resolveStack(config);
    assert.ok(
      items.includes(
        project === "site"
          ? "cms-contentful-editorial"
          : "cms-contentful-commerce"
      )
    );
    assert.match(createCommand(config), /--cms contentful/u);
    assert.match(createCommand(config), /--search algolia/u);
    assert.ok(items.includes("cms-contentful-search"));
    const basic = read(`${query}&search=none`);
    assert.match(createCommand(basic), /--without search/u);
    assert.ok(!resolveStack(basic).items.includes("cms-contentful-search"));
  }
});

await test("shared links produce the public name of the Connect add-on", () => {
  const config = read(
    "project=b2b&add-on=commerce-commercetools-connect-proxy"
  );
  assert.match(createCommand(config), /--add-on commercetools-connect-proxy/u);
  assert.ok(
    resolveStack(config).items.includes("commerce-commercetools-connect-proxy")
  );
});

await test("the configurator opens on Providers with search selected", () => {
  for (const query of [
    "",
    "project=b2c",
    "project=b2b",
    "project=b2b&commerce=shopify",
  ]) {
    const config = read(query);
    assert.equal(config.showAddOns, false);
    assert.equal(config.stack.search, "algolia");
    assert.ok(resolveStack(config).packages.includes("search-algolia"));
    assert.match(createCommand(config), /--search algolia/u);
  }
});

await test("a shared link opens Providers and keeps the selection, search opt-out and command preview", () => {
  const config = read(
    "project=b2b&cms=contentstack&auth=workos&commerce=commercetools&search=none&add-on=commerce-storefront-api&add-on=commerce-data&view=command&edit=addons&dry-run=1"
  );
  const url = new URL(
    stackUrl(config, "https://example.org/?utm_source=email", true)
  );
  assert.equal(url.hash, "#compose");
  assert.equal(url.searchParams.has("utm_source"), false);
  assert.deepEqual(readConfiguration(url.searchParams), {
    ...config,
    showAddOns: false,
  });
  const editor = new URL(stackUrl(config, "https://example.org/"));
  assert.equal(readConfiguration(editor.searchParams).showAddOns, true);
  const command = createCommand(config);
  assert.match(command, /--without search/u);
  assert.match(command, /--recipe administration.host=admin/u);
  assert.match(command, /--add-on commerce-storefront-api/u);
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

await test("switching stores keeps the Storefront API and drops incompatible add-ons", () => {
  const config = read(
    "project=b2c&commerce=commercetools&add-on=commerce-storefront-api&add-on=commerce-fulfillment-admin"
  );
  const next = configure({
    ...config,
    stack: { ...config.stack, commerce: "shopify" },
  });
  assert.deepEqual(next.addOns, ["commerce-storefront-api"]);
  assert.match(createCommand(next), /--add-on commerce-storefront-api/u);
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
  assert.ok(ct.routes.api.includes("/webhooks/commercetools"));
  assert.deepEqual(shopify.apps, ["cli", "drupal", "web"]);
});

await test("Admin fulfillment and the storefront share one API app", () => {
  const config = read(
    "project=b2c&commerce=commercetools&add-on=commerce-storefront-api&add-on=commerce-fulfillment-admin&add-on=commerce-fulfillment-api"
  );
  const result = resolveStack(config);
  assert.deepEqual(result.apps, ["admin", "api", "cli", "drupal", "web"]);
  for (const path of ["/api/storefront", "/api/admin"]) {
    assert.ok(result.routes.api.includes(path));
    assert.ok(result.routes.api.includes(`${path}/openapi.json`));
  }
  assert.ok(result.items.includes("commerce-fulfillment-api"));
  assert.deepEqual(config.addOns, [
    "commerce-fulfillment-admin",
    "commerce-storefront-api",
  ]);
});

await test("the Storefront API follows the chosen provider and checkout", () => {
  for (const commerce of ["commercetools", "shopify"]) {
    const config = read(
      `project=b2c&commerce=${commerce}&add-on=commerce-storefront-api`
    );
    const preview = resolveStack(config);
    assert.ok(preview.apps.includes("api"));
    assert.ok(preview.routes.api.includes("/api/storefront/openapi.json"));
    assert.ok(preview.items.includes(`commerce-${commerce}-api`));
    assert.equal(
      preview.items.includes("commerce-checkout-http"),
      commerce === "commercetools"
    );
    assert.ok(!preview.routes.api.includes("/api/admin"));
  }
});

await test("a fulfillment client needs only the Admin API", () => {
  const config = read(
    "project=b2c&commerce=commercetools&add-on=commerce-fulfillment-api"
  );
  const result = resolveStack(config);
  assert.deepEqual(result.apps, ["api", "cli", "drupal", "web"]);
  assert.ok(result.routes.api.includes("/api/admin"));
  assert.ok(!result.routes.api.includes("/api/storefront"));
});

await test("B2B order replay scenarios require the storefront checkout endpoints", () => {
  const project =
    "project=b2b&commerce=commercetools&add-on=commerce-fulfillment-api";
  const staff = resolveStack(read(project));
  const both = resolveStack(read(`${project}&add-on=commerce-storefront-api`));
  assert.ok(
    !staff.items.includes("commerce-commercetools-company-checkout-e2e")
  );
  assert.ok(both.items.includes("commerce-commercetools-company-checkout-e2e"));
  assert.ok(both.items.includes("commerce-b2b-http-role-authorization"));
  assert.ok(both.items.includes("commerce-checkout-http"));
});

await test("company registration installs both API routes without opting into shopping or fulfillment", () => {
  for (const commerce of ["shopify", "commercetools"]) {
    const config = read(`project=b2b&commerce=${commerce}`);
    const preview = resolveStack(config);
    assert.ok(preview.items.includes("commerce-registration-api"));
    for (const route of ["/api/storefront", "/api/admin"]) {
      assert.ok(preview.routes.api.includes(route));
      assert.ok(preview.routes.api.includes(`${route}/openapi.json`));
    }
    for (const id of ["commerce-storefront-api", "commerce-fulfillment-api"]) {
      assert.ok(!preview.items.includes(id));
      assert.ok(!createCommand(config).includes(id));
    }
  }
});

await test("a CMS can own every page, with search adding a dedicated route", () => {
  for (const cms of ["contentful", "contentstack", "drupal"]) {
    const site = `project=site&cms=${cms}&auth=none`;
    const routes = ["/[[...url]]"];
    if (cms === "drupal") {
      routes.push("/api/canvas/component-preview");
    }
    assert.deepEqual(
      resolveStack(read(`${site}&search=none`)).routes.web,
      routes
    );
    assert.deepEqual(resolveStack(read(site)).routes.web, [
      ...routes,
      "/search",
    ]);
  }
});

await test("stores keep product detail pages when catalog browsing is off", () => {
  for (const commerce of ["shopify", "commercetools"]) {
    for (const project of ["b2b", "b2c"]) {
      const store = `project=${project}&commerce=${commerce}`;
      const basic = resolveStack(read(`${store}&search=none`)).routes.web;
      const searchable = resolveStack(read(store)).routes.web;
      assert.ok(basic.includes("/products/[slug]"));
      assert.ok(basic.includes("/cart"));
      assert.equal(basic.includes("/register"), project === "b2b");
      assert.deepEqual(
        searchable.filter((page) => !basic.includes(page)),
        ["/categories", "/categories/[slug]", "/products", "/search"]
      );
    }
  }
});

await test("B2B add-ons extend the right app without exposing route group names", () => {
  const project = "project=b2b&commerce=commercetools&auth=workos";
  const base = resolveStack(read(project)).routes;
  assert.deepEqual(base.admin, ["/", "/registration-approvals"]);
  const extra = resolveStack(
    read(
      `${project}&add-on=commerce-fulfillment-admin&add-on=commerce-shopping-lists`
    )
  ).routes;
  assert.deepEqual(extra.admin, [
    "/",
    "/fulfillment",
    "/registration-approvals",
  ]);
  assert.deepEqual(
    extra.web.filter((page) => !base.web.includes(page)),
    ["/account/shopping-lists", "/account/shopping-lists/[id]"]
  );
});
