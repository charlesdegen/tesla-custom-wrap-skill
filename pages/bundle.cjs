// Run in the temporary Pages directory. Keep worker entry points and on-demand
// inference runtimes separate from the first interactive frame.
const esbuild = require("esbuild");
const { writeFileSync } = require("node:fs");
const { resolve } = require("node:path");

if (esbuild.version !== "0.28.2") throw new Error("Pages requires esbuild@0.28.2");
const result = esbuild.buildSync({
  entryPoints: ["site.js"],
  alias: {
    "three/addons": resolve("vendor"),
    three: resolve("vendor/three.module.js"),
  },
  bundle: true,
  external: ["./vendor/ort/*", "./livery.js", "./signature.js"],
  format: "esm",
  target: "es2022",
  minify: true,
  legalComments: "inline",
  write: false,
});
writeFileSync("studio.js", result.outputFiles[0].contents);
