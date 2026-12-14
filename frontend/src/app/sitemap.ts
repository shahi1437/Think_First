import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
    "https://thinkfirst.app";
  const now = new Date();
  return [
    { url: `${baseUrl}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${baseUrl}/register`, lastModified: now, changeFrequency: "monthly", priority: 0.9 },
    { url: `${baseUrl}/login/student`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${baseUrl}/login/teacher`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${baseUrl}/offline`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
  ];
}
