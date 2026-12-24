// Fumadocs indents the fences inside each tab. Give Markdown readers
// a heading for each choice and restore the original code indentation.
const tabGroup =
  /^<Tabs groupId="cms"[^>\n]*>\n(?<panels>[\s\S]*?)^<\/Tabs>$/gmu;
const tab =
  /^ {2}<Tab value="(?<label>[^"\n]+)">\n(?<body>[\s\S]*?)^ {2}<\/Tab>$/gmu;

function expandTabs(_: string, panels: string) {
  return panels
    .replaceAll(
      tab,
      (_, label: string, body: string) =>
        `### ${label}\n\n${body.replaceAll(/^ {4}/gmu, "")}`
    )
    .trimEnd();
}

// The Markdown export runs before Shiki. Give readers and agents the same
// snippets as the page, without the virtual files used to infer their types.
const typescriptFence =
  /^(?<opening>```tsx?)(?<meta>[^\n]*)\n(?<code>[\s\S]*?)^```$/gmu;
const highlightMarker = / *\/\/ \[!code (?:highlight|word:[^\]]+)\]$/gmu;
const queryMarker = /^ *\/\/ *\^[?|] *\n/gmu;

export function guideMarkdown(processed: string) {
  return processed
    .replaceAll(tabGroup, expandTabs)
    .replaceAll(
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
}
