import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import phrases from "@/i18n/messages/bn-phrases.json";

it("has Bangla for every phrase and no phrase that is never used", () => {
  const source = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => readFileSync(join("src", file), "utf8"))
    .join("\n");
  const used = new Set(
    [...source.matchAll(/\btx\(\s*("(?:[^"\\]|\\.)*")/g)].map(
      (match) => JSON.parse(match[1]) as string,
    ),
  );
  const known = Object.keys(phrases);
  expect([...used].filter((phrase) => !known.includes(phrase))).toEqual([]);
  expect(
    known.filter((phrase) => !used.has(phrase) && !source.includes(phrase)),
  ).toEqual([]);
});
