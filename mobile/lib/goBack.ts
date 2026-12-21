import { router } from "expo-router";

/**
 * Pop this screen, or fall back to a safe route when there is nothing to pop to.
 *
 * `router.back()` is a SILENT no-op when the current screen is the first in the
 * stack — a deep link straight into it, a cold start that restored it, or the
 * tail of a `router.replace` chain. A back arrow wired to a bare `router.back()`
 * then does nothing when pressed, which reads as a broken button. This never
 * dead-ends: it goes back when it can, and otherwise lands somewhere real.
 */
export function goBack(fallback = "/(app)"): void {
  if (router.canGoBack()) router.back();
  // Expo Router's typed routes reject a plain string here; the route is a known
  // in-app path, so the cast is safe and keeps callers from importing Href.
  else router.replace(fallback as never);
}
