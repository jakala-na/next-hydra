import type { ContentModel, ContentProfile, RichText } from "./model";

const body = (text: string): RichText => [
  { children: [{ text }], type: "paragraph" },
];
/** Portable version of the existing editorial and commerce recipe content. */
export function defaultContent(model: ContentModel): ContentProfile {
  return {
    announcements: [],
    assets: [],
    entries: model.locales.flatMap((locale) => [
      {
        blocks: [
          {
            body: body(
              "Explore equipment, practical guides and support for your next project."
            ),
            key: "welcome",
            links: [{ entryKey: "maintenance-guide", label: "Read our guide" }],
            tagline: "Built for your business",
            title: "Equipment and expertise for every job",
            type: "hero" as const,
          },
        ],
        key: "home",
        locale,
        path: "/",
        published: true,
        title: "Home",
        type: "page" as const,
      },
      {
        body: body(
          "Inspect equipment before every shift, track operating conditions, and follow up on maintenance findings."
        ),
        key: "maintenance-guide",
        locale,
        path: "/resources/preventive-maintenance-checklist",
        published: true,
        summary:
          "Turn inspections and service intervals into a repeatable routine.",
        title: "A practical preventive maintenance checklist",
        type: "article" as const,
      },
    ]),
    model,
    navigation: model.locales.map((locale) => ({
      items: [
        { link: { entryKey: "home", label: "Home" } },
        { link: { entryKey: "maintenance-guide", label: "Equipment guides" } },
      ],
      key: "main" as const,
      locale,
    })),
  };
}
