import type { Thing, WithContext } from "schema-dts";

type JsonLdProps = {
  code: WithContext<Thing>;
};

export const JsonLd = ({ code }: JsonLdProps) => (
  <script
    type="application/ld+json"
    // oxlint-disable-next-line react/no-danger -- JSON-LD requires a script body. Escaping "<" keeps content from closing the tag.
    dangerouslySetInnerHTML={{
      __html: JSON.stringify(code).replaceAll("<", String.raw`\u003c`),
    }}
  />
);

export type * from "schema-dts";
