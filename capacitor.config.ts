import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.manantial.biblia",
  appName: "Manantial",
  webDir: "dist-ios",
  server: {
    iosScheme: "capacitor",
    androidScheme: "https",
  },
  ios: {
    // Manantial already handles safe-area-inset-* and viewport-fit=cover in CSS.
    contentInset: "never",
    allowsLinkPreview: false,
    scrollEnabled: true,
    preferredContentMode: "mobile",
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 300,
      backgroundColor: "#011835",
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: true,
    },
  },
};

export default config;
