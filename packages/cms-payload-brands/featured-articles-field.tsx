"use client";

import { RelationshipInput, useField, useFormFields } from "@payloadcms/ui";
import { relationshipId } from "@repo/cms-payload/lib/relationships";
import type { RelationshipFieldClientProps, ValueWithRelation } from "payload";

const collections = ["pages"];
const optionFields = { kind: true, tenant: true };

function selections(ids?: number[]): ValueWithRelation[] {
  return (ids ?? []).map((value) => ({ relationTo: "pages", value }));
}

export function FeaturedArticlesField({
  field,
  path,
  readOnly,
}: RelationshipFieldClientProps) {
  const articles = useField<number[]>({ potentiallyStalePath: path });
  const tenant = useFormFields(([fields]) => fields.tenant?.value);
  const owner = relationshipId.safeParse(tenant);

  return (
    <RelationshipInput
      filterOptions={articles.filterOptions}
      formatDisplayedOptions={(groups) =>
        groups.flatMap((group) => group.options)
      }
      formatOptionLabel={({ defaultLabel, doc }) => {
        // The selected values can include documents a global admin can
        // read but the current page can no longer feature.
        const brand = relationshipId.safeParse(doc?.tenant);
        if (
          doc?.kind !== "article" ||
          (owner.success && (!brand.success || brand.data !== owner.data))
        ) {
          return "Unavailable article";
        }
        return defaultLabel;
      }}
      hasMany
      initialValue={selections(articles.initialValue)}
      label={field.label}
      onChange={(items) => {
        const ids = items.map((item) => item.value);
        const unchanged =
          ids.length === articles.value?.length &&
          ids.every((id, index) => id === articles.value[index]);
        articles.setValue(ids, unchanged);
      }}
      path={articles.path}
      readOnly={readOnly === true || articles.disabled}
      relationTo={collections}
      required={field.required}
      selectOptionFields={optionFields}
      showError={articles.showError}
      value={selections(articles.value)}
    />
  );
}
