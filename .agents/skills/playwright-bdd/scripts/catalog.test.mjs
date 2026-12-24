import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { authoringPacket, collectCatalog, renderPacket } from "./catalog.mjs";

function fixture(t, files) {
  const root = mkdtempSync(path.join(tmpdir(), "bdd-catalog-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return root;
}

const config = `
  // Loading the actual config would require credentials and execute this throw.
  throw new Error("CONFIG_MUST_NOT_EXECUTE");
  defineBddConfig({
    features: ["../../packages/*/e2e/**/*.feature"],
    steps: ["../../packages/*/e2e/**/*.steps.ts"],
  });
`;

test("reads configured literals without executing modules or exposing bodies", (t) => {
  const root = fixture(t, {
    "tests/e2e/playwright.config.ts": config,
    "packages/auth/e2e/@auth/login.steps.ts": `
      import { When } from "missing-provider";
      throw new Error("STEP_MODULE_MUST_NOT_EXECUTE");
      When("I log in as {string}", async () => {
        const secret = "BODY_MUST_NOT_APPEAR";
        When("not a registration", () => {});
      });
    `,
    "packages/auth/e2e/@auth/login.feature":
      "Feature: Login\n  Scenario: Sign in\n",
    "packages/ignored/other.steps.ts": "When('outside config', () => {});",
  });
  const catalog = collectCatalog(root);
  assert.equal(catalog.steps.length, 1);
  assert.equal(catalog.featureFiles.length, 1);
  assert.deepEqual(catalog.steps[0], {
    keyword: "When",
    binding: "missing-provider",
    defaultTags: null,
    expression: "I log in as {string}",
    patternType: "cucumber-expression",
    parameters: ["string"],
    location: "packages/auth/e2e/@auth/login.steps.ts:4",
    pathTags: ["@auth"],
    stepTags: null,
  });
  const rendered = renderPacket({
    ...catalog,
    guidance: "Guide",
    examples: [],
  });
  assert.ok(!rendered.includes("BODY_MUST_NOT_APPEAR"));
  assert.ok(!rendered.includes("not a registration"));
});

test("retains identical expressions in distinct path scopes", (t) => {
  const source =
    'import { Then } from "./fixtures"; Then("the result is shown", () => {});';
  const root = fixture(t, {
    "tests/e2e/playwright.config.ts": config,
    "packages/a/e2e/@one/a.steps.ts": source,
    "packages/a/e2e/@two/b.steps.ts": source,
  });
  const { steps } = collectCatalog(root);
  assert.equal(steps.length, 2);
  assert.deepEqual(
    steps.map((step) => step.pathTags),
    [["@one"], ["@two"]]
  );
  assert.notEqual(steps[0].location, steps[1].location);
});

test("preserves imported aliases, declared defaults, per-step tags and regexes", (t) => {
  const root = fixture(t, {
    "tests/e2e/playwright.config.ts": config,
    "packages/a/e2e/@one/@extra.steps.ts": `
      import { Given as setup, createBdd } from "playwright-bdd";
      const { When: act, Then } = createBdd(test, { tags: "@default or @other" });
      setup('a company named {string}', () => {});
      act(\`the buyer adds {int} items\`, { tags: "@eligible and not @blocked" }, () => {});
      Then(/^the total is (\\d+)$/, () => {});
    `,
  });
  const { steps } = collectCatalog(root);
  assert.deepEqual(
    steps.map((step) => step.keyword),
    ["Given", "When", "Then"]
  );
  assert.deepEqual(steps[0].pathTags, ["@one", "@extra"]);
  assert.equal(steps[1].defaultTags, "@default or @other");
  assert.equal(steps[1].stepTags, "@eligible and not @blocked");
  assert.deepEqual(steps[1].parameters, ["int"]);
  assert.equal(steps[2].patternType, "regexp");
  assert.equal(steps[2].expression, "/^the total is (\\d+)$/");
});

test("does not count comments or strings as registrations", (t) => {
  const root = fixture(t, {
    "tests/e2e/playwright.config.ts": config,
    "packages/a/e2e/a.steps.ts": `
      import { Given } from "./fixtures";
      // Given("fake", () => {});
      const text = 'Given("also fake", () => {})';
      Given("a Company called \\\"Ada's Company\\\"", () => {});
    `,
  });
  const { steps } = collectCatalog(root);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].expression, 'a Company called "Ada\'s Company"');
});

test("reports a dynamic pattern instead of silently omitting it", (t) => {
  const root = fixture(t, {
    "tests/e2e/playwright.config.ts": config,
    "packages/a/e2e/a.steps.ts":
      'import { Given } from "./fixtures"; Given(patternFromCode, () => {});',
  });
  assert.throws(
    () => collectCatalog(root),
    /a\.steps\.ts:1: Expected a literal string/u
  );
});

test("rejects computed configuration and an empty step selection", (t) => {
  const root = fixture(t, {
    "tests/e2e/playwright.config.ts":
      'defineBddConfig({ features: ["*.feature"], steps: dynamicGlobs });',
  });
  assert.throws(() => collectCatalog(root), /Expected a literal string/u);
  writeFileSync(path.join(root, "tests/e2e/playwright.config.ts"), config);
  assert.throws(() => collectCatalog(root), /No configured step files/u);
});

test("rejects unresolved option spreads and malformed source", (t) => {
  const root = fixture(t, {
    "tests/e2e/playwright.config.ts": config,
    "packages/a/e2e/a.steps.ts":
      'import { Given } from "./fixtures"; Given("a company", { ...scope }, () => {});',
  });
  assert.throws(() => collectCatalog(root), /Computed or spread options/u);
  writeFileSync(
    path.join(root, "packages/a/e2e/a.steps.ts"),
    'Given("unterminated'
  );
  assert.throws(() => collectCatalog(root), /Cannot parse/u);
});

test("requires teaching examples to remain in the configured feature inventory", (t) => {
  const root = fixture(t, {});
  assert.throws(
    () => authoringPacket(root, { featureFiles: [] }),
    /Teaching example .* is absent from the configured features/u
  );
});
