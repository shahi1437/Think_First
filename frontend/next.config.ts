import type { NextConfig } from "next";

function extractOrigin(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

const isProduction = process.env.NODE_ENV === "production";
const isHttpsDeployment =
  process.env.VERCEL === "1" ||
  (process.env.NEXT_PUBLIC_APP_URL || "").startsWith("https://");

const apiOrigin = extractOrigin(process.env.NEXT_PUBLIC_API_BASE_URL);
const supabaseOrigin = extractOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
const supabaseWsOrigin = supabaseOrigin
  ? supabaseOrigin.replace(/^http/, "ws")
  : null;

const scriptSrc = [
  "'self'",
  "'unsafe-inline'",
  ...(isProduction ? [] : ["'unsafe-eval'"]),
  "https://cdn.jsdelivr.net",
].join(" ");

const connectSrcParts = [
  "'self'",
  "https://cdn.jsdelivr.net",
  apiOrigin ?? "https://*.onrender.com",
  supabaseOrigin ?? "https://*.supabase.co",
  supabaseWsOrigin ?? "wss://*.supabase.co",
  ...(isProduction
    ? []
    : [
        "http://127.0.0.1:*",
        "http://localhost:*",
        "ws://127.0.0.1:*",
        "ws://localhost:*",
      ]),
];

const imgSrcParts = [
  "'self'",
  "data:",
  "blob:",
  supabaseOrigin ?? "https://*.supabase.co",
];

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src ${scriptSrc}`,
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "font-src 'self' data: https://cdn.jsdelivr.net",
  `img-src ${Array.from(new Set(imgSrcParts)).join(" ")}`,
  "worker-src 'self' blob: https://cdn.jsdelivr.net",
  `connect-src ${Array.from(new Set(connectSrcParts)).join(" ")}`,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(isHttpsDeployment ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=31536000; includeSubDomains",
  },
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy,
  },
];

const noStoreHeaders = [
  {
    key: "Cache-Control",
    value: "no-store, no-cache, must-revalidate, private",
  },
  { key: "Pragma", value: "no-cache" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  images: {
    formats: ["image/avif", "image/webp"],
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  ...(process.env.NEXT_OUTPUT_STANDALONE === "true"
    ? { output: "standalone" as const }
    : {}),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/student/:path*",
        headers: noStoreHeaders,
      },
      {
        source: "/teacher/:path*",
        headers: noStoreHeaders,
      },
      {
        source: "/admin/:path*",
        headers: noStoreHeaders,
      },
      {
        source: "/reset-password",
        headers: noStoreHeaders,
      },
      {
        source: "/auth/callback",
        headers: noStoreHeaders,
      },
      {
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
