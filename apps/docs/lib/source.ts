import { loader } from "fumadocs-core/source";
import type { InferPageType } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";
import { docs } from "fumadocs-mdx:collections/server";

// See https://fumadocs.dev/docs/headless/source-api for more info
export const source = loader({
  baseUrl: "/docs",
  plugins: [lucideIconsPlugin()],
  source: docs.toFumadocsSource(),
});

export function getPageImage(page: InferPageType<typeof source>) {
  const segments = [...page.slugs, "image.png"];

  return {
    segments,
    url: `/og/docs/${segments.join("/")}`,
  };
}

// The Markdown export runs before Shiki. Give readers and agents the same
// snippets as the page, without the virtual files used to infer their types.
const typescriptFence =
  /^(?<opening>```tsx?)(?<meta>[^\n]*)\n(?<code>[\s\S]*?)^```$/gmu;
const highlightMarker = / *\/\/ \[!code (?:highlight|word:[^\]]+)\]$/gmu;
const queryMarker = /^ *\/\/ *\^[?|] *\n/gmu;

export async function getLLMText(page: InferPageType<typeof source>) {
  const processed = await page.data.getText("processed");
  const markdown = processed.replaceAll(
    typescriptFence,
    (block, opening: string, meta: string, code: string) => {
      if (!meta.includes("twoslash")) {
        return block.replaceAll(highlightMarker, "");
      }
      const visible = code.split("// ---cut---\n").at(-1) ?? code;
      const title = meta.split("twoslash")[0]?.trimEnd() ?? "";
      return [
        `${opening}${title}`,
        visible.replaceAll(queryMarker, "").trimEnd(),
        "```",
      ].join("\n");
    }
  );

  return `# ${page.data.title}

${markdown}`;
}
