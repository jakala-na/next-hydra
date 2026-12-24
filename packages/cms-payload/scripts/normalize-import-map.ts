import { readFileSync, writeFileSync } from "node:fs";

const file = new URL("../base-import-map.ts", import.meta.url);
const source = readFileSync(file, "utf-8");
if (!source.includes("importMap: ImportMap")) {
  writeFileSync(
    file,
    `import type { ImportMap } from "payload";\n${source.replace("export const importMap =", "export const importMap: ImportMap =")}`
  );
}
