import { installedContentModel } from "@repo/cms-core";
import type { Homepage } from "@repo/cms-core/default-content";

export const baseModel = installedContentModel(false);

export const homepage: Homepage = ({ hero, guides }) => [hero, guides];
