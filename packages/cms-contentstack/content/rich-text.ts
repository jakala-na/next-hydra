import type { RichText } from "@repo/cms-core";

export function richTextContentstack(body: RichText) {
  return {
    children: body.map((block) => ({
      children: block.children.map((span) => ({
        text: span.text,
        type: "text",
        ...(span.marks?.includes("bold") ? { bold: true } : {}),
        ...(span.marks?.includes("italic") ? { italic: true } : {}),
      })),
      type: block.type === "heading" ? `h${block.level ?? 2}` : "p",
    })),
    type: "doc",
  };
}
