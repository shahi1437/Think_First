#!/usr/bin/env node
/**
 * i18n Audit Script
 * 1. Verifies strict key parity between messages/en.json and messages/bn.json.
 * 2. Ensures no empty translation strings and matching `{placeholder}` tokens.
 * 3. Scans `src/` for remaining hardcoded user-facing English JSX text nodes
 *    and prints a concise report (non-blocking for informational JSX scan;
 *    exits 1 if dictionary parity/integrity fails).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const feRoot = path.resolve(__dirname, "..");
const enPath = path.join(feRoot, "src", "i18n", "messages", "en.json");
const bnPath = path.join(feRoot, "src", "i18n", "messages", "bn.json");

const en = JSON.parse(fs.readFileSync(enPath, "utf-8"));
const bn = JSON.parse(fs.readFileSync(bnPath, "utf-8"));

const enKeys = Object.keys(en).sort();
const bnKeys = Object.keys(bn).sort();
const missingInBn = enKeys.filter((k) => !(k in bn));
const extraInBn = bnKeys.filter((k) => !(k in en));
const emptyEn = enKeys.filter((k) => !String(en[k] ?? "").trim());
const emptyBn = bnKeys.filter((k) => !String(bn[k] ?? "").trim());

function placeholders(str) {
  return Array.from(String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g))
    .map((m) => m[1])
    .sort()
    .join(",");
}

const mismatchedPlaceholders = enKeys.filter(
  (k) => k in bn && placeholders(en[k]) !== placeholders(bn[k]),
);

console.log(`[i18n-audit] Dictionary keys: en=${enKeys.length}, bn=${bnKeys.length}`);
if (missingInBn.length) console.error("[i18n-audit] Missing in bn.json:", missingInBn);
if (extraInBn.length) console.error("[i18n-audit] Extra in bn.json:", extraInBn);
if (emptyEn.length) console.error("[i18n-audit] Empty values in en.json:", emptyEn);
if (emptyBn.length) console.error("[i18n-audit] Empty values in bn.json:", emptyBn);
if (mismatchedPlaceholders.length) {
  console.error("[i18n-audit] Mismatched placeholders:", mismatchedPlaceholders);
}

// Scan TSX files for potential remaining hardcoded multi-word English UI text
const srcDir = path.join(feRoot, "src");
let filesScanned = 0;
let candidateFiles = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.name.endsWith(".tsx")) {
      filesScanned += 1;
      const content = fs.readFileSync(full, "utf-8");
      const hasI18n = content.includes("useT(") || content.includes("useI18n(") || content.includes("getServerTranslator");
      const matches = content.match(/>[A-Z][a-z]+(?:\s+[A-Za-z]+){2,}</g);
      if (!hasI18n && matches && matches.length > 0) {
        candidateFiles += 1;
      }
    }
  }
}
walk(srcDir);
console.log(
  `[i18n-audit] Scanned ${filesScanned} TSX files (${candidateFiles} legacy files still contain unmigrated multi-word JSX strings).`,
);

if (
  missingInBn.length ||
  extraInBn.length ||
  emptyEn.length ||
  emptyBn.length ||
  mismatchedPlaceholders.length
) {
  process.exit(1);
}
console.log("[i18n-audit] Dictionary parity & placeholder check PASSED.");
