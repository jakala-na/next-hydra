import { installedContentModel } from "@repo/cms-core";
import type { Homepage } from "@repo/cms-core/default-content";

export const baseModel = installedContentModel(true);

export const homepage: Homepage = ({ hero, guides, locale }) => [
  hero,
  {
    key: "equipment",
    limit: 3,
    title: locale === "fr-CA" ? "Équipement en vedette" : "Featured equipment",
    type: "product-collection",
  },
  guides,
];
