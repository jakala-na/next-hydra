import type { ContentModel, ContentProfile, RichText } from "./model";
const body = (text: string): RichText => [
  { type: "paragraph", children: [{ text }] },
];
/** Portable version of the existing editorial and commerce recipe content. */
export function defaultContent(model: ContentModel): ContentProfile {
  return {
    model,
    assets: [],
    entries: model.locales.flatMap((locale) => [
      {
        key: "home",
        locale,
        type: "page" as const,
        title: "Home",
        path: "/",
        published: true,
        blocks: [
          {
            key: "welcome",
            type: "hero" as const,
            title: "Equipment and expertise for every job",
            tagline: "Built for your business",
            body: body(
              "Explore equipment, practical guides and support for your next project."
            ),
            links: [{ label: "Read our guide", entryKey: "maintenance-guide" }],
          },
        ],
      },
      {
        key: "maintenance-guide",
        locale,
        type: "article" as const,
        title: "A practical preventive maintenance checklist",
        path: "/resources/preventive-maintenance-checklist",
        published: true,
        summary:
          "Turn inspections and service intervals into a repeatable routine.",
        body: body(
          "Inspect equipment before every shift, track operating conditions, and follow up on maintenance findings."
        ),
      },
    ]),
    navigation: model.locales.map((locale) => ({
      key: "main" as const,
      locale,
      items: [
        { link: { label: "Home", entryKey: "home" } },
        { link: { label: "Equipment guides", entryKey: "maintenance-guide" } },
      ],
    })),
    announcements: [],
  };
}
