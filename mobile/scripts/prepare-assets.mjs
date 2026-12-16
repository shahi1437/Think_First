import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileDir = path.resolve(__dirname, "..");
const iconsDir = path.resolve(mobileDir, "..", "frontend", "public", "icons");
const assetsDir = path.join(mobileDir, "assets");

fs.mkdirSync(assetsDir, { recursive: true });

const copies = [
  ["icon-512x512.png", "icon-only.png"],
  ["icon-maskable-512x512.png", "icon-foreground.png"],
  ["icon-512x512.png", "splash.png"],
  ["icon-512x512.png", "splash-dark.png"],
];

for (const [srcName, dstName] of copies) {
  const src = path.join(iconsDir, srcName);
  const dst = path.join(assetsDir, dstName);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing source icon: ${src}`);
  }
  fs.copyFileSync(src, dst);
}

console.log(`[mobile] Prepared Capacitor asset sources in ${assetsDir}`);
