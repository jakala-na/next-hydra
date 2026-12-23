import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { buildComponentRegistryModule } from "@drupal-canvas/headless/component-registry";
import { writeComponentManifest } from "@drupal-canvas/headless/components-endpoint";

function isFileNotFoundError(error) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const modulePath = path.resolve(projectRoot, ".canvas/components.ts");
const source = await buildComponentRegistryModule({ modulePath, projectRoot });

let currentSource;

try {
  currentSource = await readFile(modulePath, "utf-8");
} catch (error) {
  if (!isFileNotFoundError(error)) {
    throw error;
  }
}

if (currentSource !== source) {
  await mkdir(path.dirname(modulePath), { recursive: true });
  await writeFile(modulePath, source);
}

await writeComponentManifest({ projectRoot });
