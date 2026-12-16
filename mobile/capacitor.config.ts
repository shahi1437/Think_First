import type { CapacitorConfig } from "@capacitor/cli";

const rawServerUrl =
  process.env.CAPACITOR_SERVER_URL?.trim() || "https://think-first-pi.vercel.app";

let serverHost = "think-first-pi.vercel.app";
try {
  serverHost = new URL(rawServerUrl).hostname;
} catch {
  // Keep default host if env URL is malformed during local check
}

const config: CapacitorConfig = {
  appId: "com.thinkfirst.app",
  appName: "Think First",
  webDir: "www",
  server: {
    url: rawServerUrl,
    // Someone who is signed in goes straight from here to their own home screen.
    appStartPath: "/login",
    androidScheme: "https",
    cleartext: false,
    allowNavigation: [serverHost, "*.supabase.co"],
    errorPath: "index.html",
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: "#0B1120",
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: false,
      style: "DARK",
      backgroundColor: "#0B1120",
    },
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
  },
};

export default config;
