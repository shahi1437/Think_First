import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Providers } from "@/components/providers";
import iosScreens from "@/lib/pwa/ios-screens.json";
import "./globals.css";

// Vendored OFL-licensed WOFF2 variable fonts make builds independent of Google Fonts.
const plusJakarta = localFont({
  src: "./fonts/plus-jakarta-sans.woff2",
  weight: "200 800",
  display: "swap",
  variable: "--font-sans",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono.woff2",
  weight: "100 800",
  display: "swap",
  variable: "--font-mono",
  adjustFontFallback: false,
});

const notoSansBengali = localFont({
  src: "./fonts/noto-sans-bengali.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-bengali",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || "https://think-first-pi.vercel.app",
  ),
  title: {
    default: "Think First — Write code, find your mistake, learn by thinking",
    template: "%s · Think First",
  },
  description:
    "Free bilingual (Bangla & English) coding platform for Python, JavaScript, C, C++, and Java with visual lessons, sandbox tests, and AI hints.",
  applicationName: "Think First",
  manifest: "/manifest.webmanifest",
  openGraph: {
    title: "Think First — Write code, find your mistake, learn by thinking",
    description:
      "Free bilingual coding platform with animated visual lessons, real tests, and AI hints.",
    type: "website",
    images: [
      {
        url: "/illustrations/og-image.png",
        width: 1200,
        height: 630,
        alt: "Think First bilingual coding platform preview",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Think First — Learn Coding by Thinking",
    description:
      "Visual step-by-step lessons, real code tests, and bilingual guiding hints. 100% free.",
    images: ["/illustrations/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    // "black-translucent" draws a white clock over our white header.
    statusBarStyle: "default",
    title: "Think First",
    startupImage: iosScreens.map(([width, height, ratio]) => ({
      url: `/icons/splash/${width * ratio}x${height * ratio}.png`,
      media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`,
    })),
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#070d1a" },
  ],
};

// Synchronously restores stored (or system-preferred) theme and tf_lang before hydration to prevent flash
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("tf-theme");var isDark=t==="dark"||(t===null&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(isDark){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}else{document.documentElement.classList.remove("dark");document.documentElement.style.colorScheme="light";}var m=document.cookie.match(/(?:^|; )tf_lang=(bn|en)/);if(m){document.documentElement.lang=m[1];}else if(navigator.language&&navigator.language.toLowerCase().indexOf("bn")===0){document.documentElement.lang="bn";}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      dir="ltr"
      suppressHydrationWarning
      className={`${plusJakarta.variable} ${jetbrainsMono.variable} ${notoSansBengali.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
