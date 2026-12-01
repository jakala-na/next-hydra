import { describe, expect, it } from "vitest";

import {
  generateCanvasComponentTypes,
  readEntityFields,
} from "./generate-canvas-component-types.mjs";

const COMPACT_LIMIT = 3;
const DEFAULT_LIMIT = 6;
const EXPANDED_LIMIT = 9;
const LIMIT_OPTIONS = [COMPACT_LIMIT, DEFAULT_LIMIT, EXPANDED_LIMIT];

describe("generateCanvasComponentTypes", () => {
  it("generates required props, enum literals, and named slots", () => {
    const source = generateCanvasComponentTypes(
      [
        {
          machineName: "featured-items",
          props: {
            limit: { enum: LIMIT_OPTIONS, type: "integer" },
            title: { type: "string" },
          },
          required: ["title"],
          slots: { items: { title: "Items" } },
        },
      ],
      new Map()
    );

    expect(source).toContain("title: string;");
    expect(source).toContain("limit?: 3 | 6 | 9;");
    expect(source).toContain("items?: ReactNode;");
  });

  it("maps only the default slot to children", () => {
    const source = generateCanvasComponentTypes(
      [
        {
          machineName: "section",
          props: {},
          required: [],
          slots: {
            default: { title: "Content" },
            sidebar: { title: "Sidebar" },
          },
        },
      ],
      new Map()
    );

    expect(source).toContain("children?: ReactNode;");
    expect(source).toContain("sidebar?: ReactNode;");
  });

  const reference = {
    $ref: "json-schema-definitions://canvas.module/content-entity-reference",
    type: "object",
  };
  const articleCard = {
    machineName: "article-card",
    props: { article: reference },
    required: [],
    slots: {},
  };
  const articleFields = [
    "ℹ︎␜entity:node:article␝nid␞␟value",
    "ℹ︎␜entity:node:article␝title␞␟value",
    "ℹ︎␜entity:node:article␝path␞␟alias",
    "ℹ︎␜entity:node:article␝field_image␞␟entity␜␜entity:media:image␝field_media_image␞␟{alt↠alt,src↠src_with_alternate_widths}",
    "ℹ︎␜entity:node:article␝field_read_time␞␟value",
  ];

  it("types content entity references the way Canvas resolves them", () => {
    const source = generateCanvasComponentTypes(
      [articleCard],
      new Map([
        [
          "article-card:article",
          {
            expressions: articleFields,
            sample: { __type: "article", field_read_time: 4 },
          },
        ],
      ])
    );

    expect(source).toContain("__type: string;");
    expect(source).toContain("__url: string | null;");
    expect(source).toContain("id?: number | null;");
    expect(source).toContain("label?: string | null;");
    expect(source).toContain("field_image?: {");
    expect(source).toContain("field_media_image?: {");
    expect(source).toContain("src?: string | null;");
    expect(source).toContain("field_read_time?: number | null;");
    expect(source).not.toContain("fieldImage");
  });

  it("rejects mocks with keys that Canvas does not send", () => {
    expect(() =>
      generateCanvasComponentTypes(
        [articleCard],
        new Map([
          [
            "article-card:article",
            {
              expressions: articleFields,
              sample: { fieldImage: { fieldMediaImage: { src: "/a.jpg" } } },
            },
          ],
        ])
      )
    ).toThrow("Mock value 'article-card:article.fieldImage'");
  });

  it("requires entity field expressions for content entity references", () => {
    expect(() =>
      generateCanvasComponentTypes(
        [articleCard],
        new Map([["article-card:article", { expressions: [] }]])
      )
    ).toThrow("dataDependencies.entityFields");
  });
});

describe("readEntityFields", () => {
  it("reads entity field expressions per prop", () => {
    expect(
      readEntityFields(`name: Card
dataDependencies:
  entityFields:
    insight:
      - ℹ︎␜entity:node:insight␝title␞␟value
      - "ℹ︎␜entity:node:insight␝path␞␟alias"
`)
    ).toEqual({
      insight: [
        "ℹ︎␜entity:node:insight␝title␞␟value",
        "ℹ︎␜entity:node:insight␝path␞␟alias",
      ],
    });
  });
});
