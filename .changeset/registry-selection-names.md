---
"create-next-hydra": minor
---

Create a Contentful site or storefront with `--cms contentful`. Provider and add-on names now come from the source registry. Select a configured publisher explicitly with `--cms acme:contentful` or `--add-on acme:commerce/reports`.

The catalog discovers configured registry indexes and applies the same automatic recipe choices as creation. Use `catalog --details` to see which choices supply required capabilities and `catalog --graph` for the full dependency graph.

Recipes can match a purchasing choice across providers and require exactly one implementation of each capability. Upgrade the CLI before using a source registry that declares these fields. If your integrations reference internal recipe or package IDs, check `catalog --graph` for their new `recipe/` and `package/` paths. Commerce workspaces must select `commerce.purchasing` and `commerce.checkout` through recipes. B2B also requires `administration.host`. This release removes the blended storefront and deprecated add-on aliases. Use `customer-impersonation` with a host choice and select a search provider for header search.
