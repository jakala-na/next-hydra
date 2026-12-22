import * as Twoslash from "fumadocs-twoslash/ui";
import { File, Files, Folder } from "fumadocs-ui/components/files";
import * as TabsComponents from "fumadocs-ui/components/tabs";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";

import { Terminal } from "@/components/terminal-window";

export function getMDXComponents(components?: MDXComponents): MDXComponents {
  return {
    ...defaultMdxComponents,
    ...TabsComponents,
    ...Twoslash,
    File,
    Files,
    Folder,
    Terminal,
    ...components,
  };
}
