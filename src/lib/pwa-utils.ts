/**
 * Returns true when the app is running as an installed PWA on iOS
 * (launched from the home screen icon in Safari standalone mode).
 *
 * On iOS, navigating the current window to an external URL (e.g. OAuth)
 * permanently breaks standalone mode for all future launches. Detect this
 * so callers can use window.open() instead of a full-page redirect.
 */
export function isIOSStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "standalone" in window.navigator &&
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

/**
 * Returns true when the app is running in any installed PWA context
 * (standalone display mode), regardless of platform.
 */
export function isPwaStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(display-mode: standalone)").matches || isIOSStandalone();
}
