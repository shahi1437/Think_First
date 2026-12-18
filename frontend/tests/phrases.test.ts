import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import shared from "@/i18n/messages/bn-phrases.json";
import staff from "@/i18n/messages/bn-staff-phrases.json";

const files = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file))
  .map((file) => readFileSync(join("src", file), "utf8").replaceAll('\\"', '"'));
const staffFiles = files.filter((text) => text.includes('"@/i18n/staff-phrases"'));
const sharedFiles = files.filter((text) => !staffFiles.includes(text));

const used = (texts: string[]) =>
  new Set(
    texts.flatMap((text) =>
      [...text.matchAll(/\btx\(\s*("(?:[^"\\]|\\.)*")/g)].map(
        (match) => JSON.parse(match[1]) as string,
      ),
    ),
  );

describe("Bangla phrases", () => {
  it("exist for everything on shared and learner screens", () => {
    const missing = [...used(sharedFiles)].filter((phrase) => !(phrase in shared));
    expect(missing).toEqual([]);
  });

  it("exist for everything on teacher and admin screens", () => {
    const missing = [...used(staffFiles)].filter(
      (phrase) => !(phrase in staff) && !(phrase in shared),
    );
    expect(missing).toEqual([]);
  });

  it("are all still in use", () => {
    const inUse = used(files);
    const source = files.join("\n");
    const stale = [...Object.keys(shared), ...Object.keys(staff)].filter(
      (phrase) => !inUse.has(phrase) && !source.includes(phrase),
    );
    expect(stale).toEqual([]);
  });
});
