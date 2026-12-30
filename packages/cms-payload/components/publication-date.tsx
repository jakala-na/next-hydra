"use client";

import {
  FieldError,
  FieldLabel,
  useField,
  useTranslation,
} from "@payloadcms/ui";
import type { DateFieldClientProps } from "payload";

import { formatArticleDate, publicationDay } from "../lib/article-date";

// A calendar day must not be converted into the browser's time zone.
export function PublicationDateField({
  field,
  path,
  readOnly,
}: DateFieldClientProps) {
  const date = useField<string | null>({ path });
  const id = `field-${path}`;
  return (
    <div className="field-type text">
      <FieldLabel htmlFor={id} label={field.label} required={field.required} />
      <FieldError path={path} showError={date.showError} />
      <input
        className="form-input"
        id={id}
        onChange={({ currentTarget }) => {
          date.setValue(currentTarget.valueAsDate?.toISOString() ?? null);
        }}
        readOnly={readOnly === true || date.disabled}
        type="date"
        value={publicationDay(date.value)}
      />
    </div>
  );
}

export function PublicationDateCell({
  cellData,
}: {
  cellData?: string | null;
}) {
  const { i18n } = useTranslation();
  return <span>{formatArticleDate(cellData, i18n.language)}</span>;
}
