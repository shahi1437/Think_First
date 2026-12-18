import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");
const sourceDir = path.join(
  frontendRoot,
  "node_modules",
  "monaco-editor",
  "min",
  "vs",
);
const targetDir = path.join(frontendRoot, "public", "monaco", "vs");

if (!fs.existsSync(sourceDir)) {
  console.warn(
    `[copy-monaco] Source not found at ${sourceDir}; skipping Monaco asset copy.`,
  );
  process.exit(0);
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.mkdirSync(path.dirname(targetDir), { recursive: true });
fs.cpSync(sourceDir, targetDir, { recursive: true });
console.log(`[copy-monaco] Copied self-hosted Monaco assets to ${targetDir}`);
