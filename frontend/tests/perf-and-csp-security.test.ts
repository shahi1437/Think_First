import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Next.js Production CSP & Performance Configuration", () => {
  it("removes unsafe-eval and wildcard https:/wss: from production CSP and enables package/image optimizations", () => {
    const configPath = path.resolve(process.cwd(), "next.config.ts");
    const source = fs.readFileSync(configPath, "utf-8");

    expect(source).toContain('...(isProduction ? [] : ["\'unsafe-eval\'"])');
    expect(source).not.toContain('"img-src \'self\' data: blob: https:"');
    expect(source).not.toContain(
      '"connect-src \'self\' https: http://127.0.0.1:*',
    );
    expect(source).toContain('formats: ["image/avif", "image/webp"]');
    expect(source).toContain('optimizePackageImports: ["lucide-react"]');
    expect(source).toContain("compress: true");
    expect(source).toContain("upgrade-insecure-requests");
  });

  it("self-hosts Noto_Sans_Bengali via next/font/google in layout.tsx", () => {
    const layoutPath = path.resolve(process.cwd(), "src/app/layout.tsx");
    const source = fs.readFileSync(layoutPath, "utf-8");
    expect(source).toContain("Noto_Sans_Bengali");
    expect(source).toContain('variable: "--font-bengali"');
  });
});
