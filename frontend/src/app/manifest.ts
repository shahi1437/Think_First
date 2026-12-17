import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Think_First (CodeMentor AI)",
    short_name: "Think First",
    description:
      "Multi-language programming and debugging learning platform (Python, JavaScript, C, C++, Java) with isolated code execution, error diagnosis, AI guidance, and offline lesson reading.",
    // Someone who is signed in goes straight from here to their own home screen.
    start_url: "/login?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    orientation: "any",
    background_color: "#070d1a",
    theme_color: "#070d1a",
    lang: "en",
    categories: ["education", "developer", "productivity"],
    icons: [
      {
        src: "/icons/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Student Portal",
        short_name: "Student",
        description: "Sign in to your Think_First Student workspace",
        url: "/login/student",
        icons: [
          {
            src: "/icons/icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
        ],
      },
      {
        name: "Teacher Portal",
        short_name: "Teacher",
        description: "Sign in to manage classes and coding assignments",
        url: "/login/teacher",
        icons: [
          {
            src: "/icons/icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
        ],
      },
      {
        name: "Offline Lessons",
        short_name: "Offline",
        description: "Open your downloaded lessons while offline",
        url: "/offline",
        icons: [
          {
            src: "/icons/icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
        ],
      },
    ],
  };
}
