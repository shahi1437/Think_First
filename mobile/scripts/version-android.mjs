// Android installs an update only over the same or a lower version code, and the template always says 1.
import fs from "node:fs";

const file = new URL("../android/app/build.gradle", import.meta.url);
const code = Number(process.env.ANDROID_VERSION_CODE);
const tag = /^v(\d+\.\d+\.\d+)$/.exec(process.env.ANDROID_VERSION_NAME ?? "");
if (!Number.isInteger(code) || code < 1) throw new Error("ANDROID_VERSION_CODE must be a whole number.");
const gradle = fs.readFileSync(file, "utf8");
const next = gradle
  .replace(/versionCode \d+/, `versionCode ${code}`)
  .replace(/versionName "[^"]*"/, `versionName "${tag ? tag[1] : `2.0.${code}`}"`);
if (next === gradle) throw new Error("The Android template changed: no version to set.");
fs.writeFileSync(file, next);
console.log(next.match(/version(Code|Name) .*/g).join(", "));
