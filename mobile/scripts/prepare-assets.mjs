import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const mobileDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iconsDir = path.resolve(mobileDir, "..", "frontend", "public", "icons");
const assetsDir = path.join(mobileDir, "assets");
const BACKGROUND = "#0B1120";

fs.mkdirSync(assetsDir, { recursive: true });

const icon = path.join(iconsDir, "icon-512x512.png");
const maskable = path.join(iconsDir, "icon-maskable-512x512.png");
const output = (name) => path.join(assetsDir, name);

const solid = (size) =>
  sharp({ create: { width: size, height: size, channels: 4, background: BACKGROUND } });

await sharp(icon).resize(1024, 1024).png().toFile(output("icon-only.png"));
await sharp(maskable).resize(1024, 1024).png().toFile(output("icon-foreground.png"));
// Android draws the adaptive icon from two layers and will not build without this one.
await solid(1024).png().toFile(output("icon-background.png"));

const logo = await sharp(icon).resize(640, 640).toBuffer();
for (const name of ["splash.png", "splash-dark.png"]) {
  await solid(2732)
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toFile(output(name));
}

console.log(`[mobile] Prepared Capacitor asset sources in ${assetsDir}`);
