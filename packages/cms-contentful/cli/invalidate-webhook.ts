export const invalidateWebhook = {
  id: "invalidate",
  path: "/api/cms/invalidate",
  topics: [
    "Entry.publish",
    "Entry.unpublish",
    "Entry.delete",
    "Asset.publish",
    "Asset.unpublish",
    "Asset.delete",
  ],
  verification:
    "Publish a change for each enabled frontend. Check HTTP 200, a positive invalidated count and the updated page. Webhooks invalidate immediately in both modes. To extend the fallback from 15 minutes to 24 hours, set CMS_CACHE_MODE=webhook on the verified frontend and redeploy. Publish again and confirm cacheMode is webhook in the response.",
};
