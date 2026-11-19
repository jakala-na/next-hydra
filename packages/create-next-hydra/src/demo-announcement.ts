import { isMap, isScalar, isSeq, parseDocument } from "yaml";

import { parseJsonObject } from "./json-template.ts";

const contentstackSeed =
  /^packages\/cms-contentstack\/recipe\/entries\/announcement\/[^/]+\/[^/]+\.json$/u;
const drupalSiteVariant =
  "apps/drupal/recipes/next-hydra-base/config/canvas.page_variant.site.yml";
const drupalAnnouncementId = "bc54b1e8-11e8-4eeb-9e06-2044b01bcc01";

export function isDemoAnnouncementSource(target: string): boolean {
  return target === drupalSiteVariant || contentstackSeed.test(target);
}

export function removeDemoAnnouncement(target: string, source: string): string {
  if (target !== drupalSiteVariant) {
    const entries = parseJsonObject(source, target);
    if (!Object.hasOwn(entries, "bltdemoannouncement")) {
      return source;
    }
    delete entries.bltdemoannouncement;
    return `${JSON.stringify(entries, null, 2)}\n`;
  }

  const document = parseDocument(source);
  const announcement = ["component_tree", drupalAnnouncementId];
  if (document.errors.length > 0) {
    throw new Error(`Invalid YAML in ${target}`);
  }
  if (document.getIn([...announcement, "component_id"]) !== "js.announcement") {
    return source;
  }
  document.deleteIn(announcement);

  const tree = document.get("component_tree", true);
  const hasAnnouncement =
    isMap(tree) &&
    tree.items.some(
      ({ value }) =>
        isMap(value) && value.get("component_id") === "js.announcement"
    );
  const dependencies = document.getIn(["dependencies", "config"], true);
  if (!hasAnnouncement && isSeq(dependencies)) {
    const index = dependencies.items.findIndex(
      (entry) =>
        isScalar(entry) && entry.value === "canvas.component.js.announcement"
    );
    if (index >= 0) {
      dependencies.delete(index);
    }
  }
  return document.toString();
}
