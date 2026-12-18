// Draws the pictures that iPhone shows while the Home Screen app starts. Without them it is a blank
// page. Run by hand after the logo changes: node mobile/scripts/ios-splash.mjs
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = new URL("../../frontend/", import.meta.url);
const screens = JSON.parse(fs.readFileSync(new URL("src/lib/pwa/ios-screens.json", root), "utf8"));
const out = new URL("public/icons/splash/", root);
fs.mkdirSync(out, { recursive: true });

for (const [width, height, ratio] of screens) {
  const [w, h] = [width * ratio, height * ratio];
  const logo = await sharp(fileURLToPath(new URL("public/icons/icon-512x512.png", root)))
    .resize(Math.round(w * 0.28))
    .toBuffer();
  await sharp({ create: { width: w, height: h, channels: 3, background: "#070d1a" } })
    .composite([{ input: logo, gravity: "centre" }])
    .png({ palette: true, compressionLevel: 9 })
    .toFile(fileURLToPath(new URL(`${w}x${h}.png`, out)));
}
console.log(`${screens.length} start screens`);
