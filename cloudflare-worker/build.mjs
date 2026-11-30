import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { InputConfigSchema } from "@cloudflare/config";
import {
  cleanBuildOutputDir,
  getWorkerBundleDir,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from "@cloudflare/build-output-utils";
import rawConfig from "./cloudflare.config.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDistDir = path.resolve(__dirname, "..", "frontend", "dist");

async function main() {
  await cleanBuildOutputDir(__dirname);

  const parsedRoot = InputConfigSchema.parse(rawConfig);
  const { worker, containers: _containers, ...settings } = parsedRoot;
  void _containers;
  if (!worker) {
    throw new Error("cloudflare.config.ts must define a worker");
  }

  await writeRootConfig(__dirname, settings, {
    isPreview: false,
    mode: "production",
  });

  const bundleDir = getWorkerBundleDir(__dirname);
  await build({
    entryPoints: [path.resolve(__dirname, "src", "index.ts")],
    bundle: true,
    format: "esm",
    target: "es2023",
    platform: "neutral",
    mainFields: ["browser", "module", "main"],
    outfile: path.join(bundleDir, "index.js"),
    minify: true,
  });

  await writeAssets({
    root: __dirname,
    sourceDirectory: frontendDistDir,
  });

  await writeWorkerConfig({
    root: __dirname,
    config: worker,
    manifest: {
      type: "partial",
      mainModule: "index.js",
      modules: {},
    },
  });

  console.log("Cloudflare Build Output v0 generated cleanly.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
