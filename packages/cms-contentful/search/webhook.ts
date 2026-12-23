export const searchIndexWebhook = {
  id: "search-index",
  path: "/api/cms/search-index",
  topics: ["Entry.publish", "Entry.unpublish"],
  verification:
    "Publish an article or landing page and check the indexing response and its record in the Content index.",
};
