import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ||
    "https://thinkfirst.app";
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/register", "/login/student", "/login/teacher"],
      disallow: ["/student/", "/teacher/", "/admin/", "/api/", "/auth/"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
