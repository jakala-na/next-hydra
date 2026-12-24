import { copyFile } from "node:fs/promises";

import { build } from "esbuild";

const outdir = "dist";
await build({
  bundle: true,
  entryPoints: ["src/main.tsx", "src/styles.css"],
  jsx: "automatic",
  minify: true,
  outdir,
  target: "es2022",
});
await copyFile("index.html", `${outdir}/index.html`);
