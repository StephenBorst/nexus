import { writeFileSync, existsSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
// The manifest itself lives in tools/manifest/manifest.mjs (one source, pinned by its test).
import { manifestJson } from "../tools/manifest/manifest.mjs";
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function writeManifestFiles(json: string) {
  for (const name of ["manifest.json", "manifest.webmanifest"]) {
    const publicPath = join(__dirname, `../public/${name}`);
    writeFileSync(publicPath, json);
    console.log(`✓ Generated: public/${name}`);

    const buildPath = join(__dirname, `../build/client/${name}`);
    if (existsSync(join(__dirname, "../build/client"))) {
      writeFileSync(buildPath, json);
      console.log(`✓ Generated: build/client/${name}`);
    }
  }
}

try {
  console.log("\n🔨 Generating PWA manifest...\n");
  writeManifestFiles(manifestJson());
  console.log("\n✅ Manifest generation complete!\n");
} catch (error) {
  console.error("❌ Error generating manifest:", (error as Error).message);
}
