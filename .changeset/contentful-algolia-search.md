---
"create-next-hydra": patch
---

Choose Contentful with Algolia to index published articles and landing pages in each site locale. The web app receives signed publication events, and the CLI provisions the search webhook alongside cache invalidation. Use `search reindex` to backfill or repair records without republishing content.

The web app now requests `/` directly from the CMS. If you previously configured a homepage override, publish the root page at `/` in Contentful or Contentstack, or select the front page in Drupal. Update links to moved pages and reindex affected records.
