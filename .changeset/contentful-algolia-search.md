---
"create-next-hydra": patch
---

Choose Contentful with Algolia to index published articles and landing pages in each site locale. The web app receives signed publication events, and the CLI provisions the search webhook alongside cache invalidation. Use `search reindex` to backfill or repair records without republishing content.

The web app now requests `/` directly from the CMS. If you previously configured a homepage override, publish the root page at `/` in Contentful or Contentstack, or select the front page in Drupal. Update links to moved pages and reindex affected records.

For existing Contentful environments, review `cms migrate plan` and run `cms migrate` to add path validation and uniqueness to articles and landing pages. Check published paths for duplicates and remove locale prefixes before reindexing. Autocomplete and results now use the same localized links.

Contentful and Contentstack webhooks now revalidate page paths across site locales. Update manual invalidation requests to use `cms` for all published reads or `entry:<id>` and `asset:<id>` for shared references.
