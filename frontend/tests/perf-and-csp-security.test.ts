import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolveVitalsEndpoint,
  sanitizeWebVitalPathname,
} from "@/components/web-vitals-reporter";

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
    expect(source).not.toContain("cdn.jsdelivr.net");
  });

  it("self-hosts Monaco assets via build script and loader.config", () => {
    const scriptPath = path.resolve(process.cwd(), "scripts/copy-monaco.mjs");
    expect(fs.existsSync(scriptPath)).toBe(true);
    const editorSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/features/workspace/code-editor.tsx"),
      "utf-8",
    );
    expect(editorSrc).toContain('paths: { vs: MONACO_SELF_HOSTED_VS_PATH }');
    expect(editorSrc).toContain('"/monaco/vs"');
  });

  it("self-hosts Noto_Sans_Bengali via next/font/google in layout.tsx", () => {
    const layoutPath = path.resolve(process.cwd(), "src/app/layout.tsx");
    const source = fs.readFileSync(layoutPath, "utf-8");
    expect(source).toContain("Noto_Sans_Bengali");
    expect(source).toContain('variable: "--font-bengali"');
  });

  it("sanitizes Web Vitals paths to strip UUIDs, numeric IDs, and query strings", () => {
    expect(
      sanitizeWebVitalPathname(
        "/student/problems/11111111-2222-3333-4444-555555555555?token=secret#top",
      ),
    ).toBe("/student/problems/:id");
    expect(sanitizeWebVitalPathname("/teacher/classes/99/roster")).toBe(
      "/teacher/classes/:id/roster",
    );
  });

  it("never falls back to http://localhost in production Web Vitals endpoint resolution", () => {
    expect(resolveVitalsEndpoint({ nodeEnv: "production" })).toBeNull();
    expect(
      resolveVitalsEndpoint({
        nodeEnv: "production",
        apiBaseUrl: "http://localhost:8000",
      }),
    ).toBeNull();
    expect(
      resolveVitalsEndpoint({
        nodeEnv: "production",
        apiBaseUrl: "https://codementor-ai-backend-6sbr.onrender.com/",
      }),
    ).toBe(
      "https://codementor-ai-backend-6sbr.onrender.com/api/v1/telemetry/web-vitals",
    );
    expect(
      resolveVitalsEndpoint({
        nodeEnv: "development",
        apiBaseUrl: "https://codementor-ai-backend-6sbr.onrender.com",
      }),
    ).toBeNull();
  });

  it("throttles 3D hover pointermove updates with requestAnimationFrame", () => {
    for (const rel of [
      "src/components/three-d/hero-workspace-3d.tsx",
      "src/components/three-d/auth-stage-3d.tsx",
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), "utf-8");
      expect(src).toContain("requestAnimationFrame");
      expect(src).toContain("cancelAnimationFrame");
    }
  });
});
