export type InstallPlatform =
  | "ios"
  | "android"
  | "windows"
  | "macos"
  | "linux"
  | "unknown";

export type InstallBrowser =
  | "safari"
  | "chrome"
  | "edge"
  | "firefox"
  | "samsung"
  | "other";

export interface DevicePlatformInfo {
  platform: InstallPlatform;
  browser: InstallBrowser;
  isTouchDevice: boolean;
}

export interface InstallInstructionGuide {
  title: string;
  subtitle: string;
  steps: string[];
  note?: string;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const standaloneMedia = window.matchMedia?.(
      "(display-mode: standalone)",
    )?.matches;
    const wcoMedia = window.matchMedia?.(
      "(display-mode: window-controls-overlay)",
    )?.matches;
    const iosStandalone =
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
      true;
    return Boolean(standaloneMedia || wcoMedia || iosStandalone);
  } catch {
    return false;
  }
}

export function detectInstallPlatform(
  userAgent?: string,
  navPlatform?: string,
  maxTouchPoints?: number,
): DevicePlatformInfo {
  const ua =
    userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
  const plat =
    navPlatform ?? (typeof navigator !== "undefined" ? navigator.platform : "");
  const touchPoints =
    maxTouchPoints ??
    (typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0);

  const lowerUa = ua.toLowerCase();
  const lowerPlat = plat.toLowerCase();

  let platform: InstallPlatform = "unknown";
  const isIpadDesktopUa =
    (lowerPlat === "macintel" || lowerUa.includes("macintosh")) &&
    touchPoints > 1;
  if (/iphone|ipad|ipod/.test(lowerUa) || isIpadDesktopUa) {
    platform = "ios";
  } else if (lowerUa.includes("android")) {
    platform = "android";
  } else if (lowerUa.includes("windows")) {
    platform = "windows";
  } else if (lowerUa.includes("mac os") || lowerUa.includes("macintosh")) {
    platform = "macos";
  } else if (lowerUa.includes("linux") || lowerUa.includes("x11")) {
    platform = "linux";
  } else if (lowerPlat.includes("win")) {
    platform = "windows";
  } else if (lowerPlat.includes("mac")) {
    platform = "macos";
  }

  let browser: InstallBrowser = "other";
  if (lowerUa.includes("edg/") || lowerUa.includes("edga/") || lowerUa.includes("edgios/")) {
    browser = "edge";
  } else if (lowerUa.includes("samsungbrowser/")) {
    browser = "samsung";
  } else if (lowerUa.includes("firefox/") || lowerUa.includes("fxios/")) {
    browser = "firefox";
  } else if (
    (lowerUa.includes("chrome/") || lowerUa.includes("crios/")) &&
    !lowerUa.includes("edg/")
  ) {
    browser = "chrome";
  } else if (lowerUa.includes("safari/")) {
    browser = "safari";
  }

  return {
    platform,
    browser,
    isTouchDevice: touchPoints > 0 || platform === "ios" || platform === "android",
  };
}

export function getInstallInstructions(
  info: DevicePlatformInfo,
): InstallInstructionGuide {
  if (info.platform === "ios") {
    if (info.browser === "safari") {
      return {
        title: "Install Think First on iPhone & iPad",
        subtitle: "Add Think First directly to your Home Screen using Safari.",
        steps: [
          "Tap the Share button (square with an upward arrow) in Safari's toolbar.",
          "Scroll down and tap \"Add to Home Screen\".",
          "Confirm the name \"Think First\" and tap \"Add\" in the top-right corner.",
        ],
        note: "Think First will open full-screen like a native app from your Home Screen.",
      };
    }
    return {
      title: "Install Think First on iPhone & iPad",
      subtitle: "iOS requires Safari to add web apps to the Home Screen.",
      steps: [
        "Open this Think First link in Apple Safari.",
        "Tap the Share button in Safari's bottom toolbar.",
        "Choose \"Add to Home Screen\" and tap \"Add\".",
      ],
      note: "Once installed, you can launch Think First directly from your Home Screen.",
    };
  }

  if (info.platform === "android") {
    return {
      title: "Install Think First on Android",
      subtitle: "Install Think First to launch it from your Android app drawer.",
      steps: [
        "Open the browser menu (three dots in the top-right corner of Chrome, Edge, or Samsung Internet).",
        "Tap \"Install app\" or \"Add to Home screen\".",
        "Confirm \"Install\" to add Think First to your home screen and app drawer.",
      ],
      note: "If you previously dismissed the install prompt, Chrome and Edge still allow installing anytime from the browser menu.",
    };
  }

  if (info.platform === "macos" && info.browser === "safari") {
    return {
      title: "Install Think First on macOS Safari",
      subtitle: "Add Think First to your Mac Dock as a standalone desktop app.",
      steps: [
        "In Safari's menu bar, click \"File\" → \"Add to Dock...\" (or click the Share button in the toolbar and choose \"Add to Dock\").",
        "Confirm the app name \"Think First\" and click \"Add\".",
        "Launch Think First anytime from your Dock or Launchpad.",
      ],
      note: "Requires macOS Sonoma (14) or newer in Safari, or install via Chrome/Edge on any macOS version.",
    };
  }

  if (info.platform === "windows" || info.platform === "macos" || info.platform === "linux") {
    if (info.browser === "firefox") {
      return {
        title: "Install Think First on Desktop",
        subtitle:
          "Desktop Firefox does not provide native PWA installation out of the box.",
        steps: [
          "You can keep using Think First right here in Firefox with full features.",
          "To install Think First as a standalone desktop window, open it in Google Chrome, Microsoft Edge, or Safari (macOS 14+).",
          "Click the install icon in the browser address bar or choose \"Install Think First\" from the menu.",
        ],
      };
    }

    return {
      title: `Install Think First on ${
        info.platform === "windows"
          ? "Windows"
          : info.platform === "macos"
            ? "macOS"
            : "Linux"
      }`,
      subtitle: "Install Think First for a dedicated desktop app window.",
      steps: [
        "Look for the Install icon in the right side of the Chrome or Edge address bar.",
        "Or open the browser menu (⋮ / ⋯) and select \"Save and share\" → \"Install Think First\" (or \"Apps\" → \"Install this site as an app\").",
        "Confirm \"Install\" to pin Think First to your Start Menu, Dock, or desktop.",
      ],
    };
  }

  return {
    title: "Install Think First",
    subtitle: "Launch Think First like a native app on supported devices.",
    steps: [
      "On Android, Windows, macOS, or Linux: open Think First in Chrome or Edge and choose \"Install app\" from the browser menu.",
      "On iPhone or iPad: open Think First in Safari, tap Share, and choose \"Add to Home Screen\".",
      "On macOS Safari: choose File → Add to Dock.",
    ],
  };
}
